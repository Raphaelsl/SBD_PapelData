const { pool } = require('../db');

const VALID_PAYMENT_METHODS = ['PIX', 'DINHEIRO', 'CARTAO_CREDITO', 'CARTAO_DEBITO'];

class SaleBusinessError extends Error {
    constructor(message) {
        super(message);
        this.name = 'SaleBusinessError';
    }
}

async function findAllSales() {
    const sql = `
        SELECT
            v.id_venda,
            v.id_cliente,
            v.data_venda,
            v.valor_total,
            v.forma_pagamento,
            c.nome AS cliente_nome,
            COUNT(iv.id_item)::INT AS total_itens_distintos,
            COALESCE(SUM(iv.qtd), 0)::INT AS total_unidades
        FROM venda v
        LEFT JOIN cliente c ON c.id_cliente = v.id_cliente
        LEFT JOIN item_venda iv ON iv.id_venda = v.id_venda
        GROUP BY v.id_venda, c.id_cliente
        ORDER BY v.data_venda DESC, v.id_venda DESC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

async function findSaleById(saleId) {
    const headerSql = `
        SELECT
            v.id_venda,
            v.id_cliente,
            v.data_venda,
            v.valor_total,
            v.forma_pagamento,
            c.nome AS cliente_nome,
            c.cpf_cnpj AS cliente_cpf_cnpj
        FROM venda v
        LEFT JOIN cliente c ON c.id_cliente = v.id_cliente
        WHERE v.id_venda = $1
    `;
    const headerResult = await pool.query(headerSql, [saleId]);
    if (headerResult.rows.length === 0) {
        return null;
    }

    const itemsSql = `
        SELECT
            iv.id_venda,
            iv.id_item,
            iv.qtd,
            iv.preco_uni_historico,
            iv.subtotal,
            ic.nome AS item_nome,
            ic.tipo_item
        FROM item_venda iv
        INNER JOIN item_catalogo ic ON ic.id_item = iv.id_item
        WHERE iv.id_venda = $1
        ORDER BY ic.tipo_item ASC, ic.nome ASC
    `;
    const itemsResult = await pool.query(itemsSql, [saleId]);

    return {
        ...headerResult.rows[0],
        items: itemsResult.rows,
    };
}

async function findSellableCatalogItems() {
    const sql = `
        SELECT
            ic.id_item,
            ic.nome,
            ic.tipo_item,
            COALESCE(p.preco_venda, s.preco_base_unid)::NUMERIC(10,2) AS preco_unitario,
            p.qtd_estoque
        FROM item_catalogo ic
        LEFT JOIN produto p ON p.id_item = ic.id_item
        LEFT JOIN servico s ON s.id_item = ic.id_item
        WHERE ic.ativo = TRUE
          AND (ic.tipo_item = 'SERVICO' OR COALESCE(p.qtd_estoque, 0) > 0)
        ORDER BY ic.tipo_item ASC, ic.nome ASC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

async function createSaleTransaction({ customerId = null, paymentMethod, items }) {
    // Consolidate duplicate items sent in the cart so PK (id_venda, id_item) is respected
    const consolidatedMap = new Map();
    for (const entry of items) {
        const currentQty = consolidatedMap.get(entry.itemId) || 0;
        consolidatedMap.set(entry.itemId, currentQty + entry.quantity);
    }

    // Sort IDs to acquire row locks in deterministic order (prevents deadlocks)
    const sortedEntries = Array.from(consolidatedMap.entries()).sort((a, b) => a[0] - b[0]);

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const preparedLines = [];
        let saleTotal = 0;

        for (const [itemId, quantity] of sortedEntries) {
            const lockItemSql = `
                SELECT
                    ic.id_item,
                    ic.nome,
                    ic.tipo_item,
                    ic.ativo,
                    p.qtd_estoque,
                    COALESCE(p.preco_venda, s.preco_base_unid)::NUMERIC(10,2) AS preco_unitario
                FROM item_catalogo ic
                LEFT JOIN produto p ON p.id_item = ic.id_item
                LEFT JOIN servico s ON s.id_item = ic.id_item
                WHERE ic.id_item = $1
                FOR UPDATE OF ic
            `;
            const { rows } = await client.query(lockItemSql, [itemId]);

            if (rows.length === 0 || !rows[0].ativo) {
                throw new SaleBusinessError(`O item #${itemId} não existe ou está inativo no catálogo.`);
            }

            const dbItem = rows[0];

            if (dbItem.tipo_item === 'PRODUTO') {
                // Also lock the specialization row in produto before decrementing stock
                const lockProductSql = `
                    SELECT qtd_estoque
                    FROM produto
                    WHERE id_item = $1
                    FOR UPDATE
                `;
                const prodLock = await client.query(lockProductSql, [itemId]);
                const availableStock = prodLock.rows[0].qtd_estoque;

                if (availableStock < quantity) {
                    throw new SaleBusinessError(
                        `Estoque insuficiente para "${dbItem.nome}" (disponível: ${availableStock}, solicitado: ${quantity}).`
                    );
                }
            }

            const unitPrice = Number(dbItem.preco_unitario);
            const subtotal = Number((unitPrice * quantity).toFixed(2));
            saleTotal = Number((saleTotal + subtotal).toFixed(2));

            preparedLines.push({
                itemId,
                itemType: dbItem.tipo_item,
                quantity,
                unitPrice,
                subtotal,
            });
        }

        const insertSaleSql = `
            INSERT INTO venda (id_cliente, valor_total, forma_pagamento)
            VALUES ($1, $2, $3)
            RETURNING id_venda
        `;
        const saleResult = await client.query(insertSaleSql, [
            customerId || null,
            saleTotal,
            paymentMethod,
        ]);
        const newSaleId = saleResult.rows[0].id_venda;

        for (const line of preparedLines) {
            const insertItemSql = `
                INSERT INTO item_venda (id_venda, id_item, qtd, preco_uni_historico, subtotal)
                VALUES ($1, $2, $3, $4, $5)
            `;
            await client.query(insertItemSql, [
                newSaleId,
                line.itemId,
                line.quantity,
                line.unitPrice,
                line.subtotal,
            ]);

            if (line.itemType === 'PRODUTO') {
                const decrementStockSql = `
                    UPDATE produto
                    SET qtd_estoque = qtd_estoque - $1
                    WHERE id_item = $2
                `;
                await client.query(decrementStockSql, [line.quantity, line.itemId]);
            }
        }

        await client.query('COMMIT');
        return newSaleId;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

module.exports = {
    VALID_PAYMENT_METHODS,
    SaleBusinessError,
    findAllSales,
    findSaleById,
    findSellableCatalogItems,
    createSaleTransaction,
};