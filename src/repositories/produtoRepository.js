const { pool } = require('../db');

async function findAllProducts({ search = '', lowStockOnly = false } = {}) {
    const params = [];
    const conditions = ["ic.tipo_item = 'PRODUTO'"];

    if (search && search.trim() !== '') {
        params.push(`%${search.trim()}%`);
        conditions.push(
            `(ic.nome ILIKE $${params.length} OR COALESCE(p.cod_barras, '') ILIKE $${params.length})`
        );
    }

    if (lowStockOnly) {
        conditions.push('p.qtd_estoque < p.estoque_min');
    }

    const sql = `
        SELECT
            ic.id_item,
            ic.nome,
            ic.descricao,
            ic.ativo,
            p.cod_barras,
            p.qtd_estoque,
            p.estoque_min,
            p.preco_custo,
            p.preco_venda,
            p.id_fornecedor,
            f.razao_social AS fornecedor_nome,
            (p.qtd_estoque < p.estoque_min) AS estoque_baixo
        FROM item_catalogo ic
        INNER JOIN produto p ON p.id_item = ic.id_item
        INNER JOIN fornecedor f ON f.id_fornecedor = p.id_fornecedor
        WHERE ${conditions.join(' AND ')}
        ORDER BY ic.id_item ASC
    `;

    const { rows } = await pool.query(sql, params);
    return rows;
}

async function findProductById(itemId) {
    const sql = `
        SELECT
            ic.id_item,
            ic.nome,
            ic.descricao,
            ic.ativo,
            p.cod_barras,
            p.qtd_estoque,
            p.estoque_min,
            p.preco_custo,
            p.preco_venda,
            p.id_fornecedor,
            f.razao_social AS fornecedor_nome
        FROM item_catalogo ic
        INNER JOIN produto p ON p.id_item = ic.id_item
        INNER JOIN fornecedor f ON f.id_fornecedor = p.id_fornecedor
        WHERE ic.id_item = $1 AND ic.tipo_item = 'PRODUTO'
    `;

    const { rows } = await pool.query(sql, [itemId]);
    return rows[0] || null;
}

async function findAllSuppliers() {
    const sql = `
        SELECT id_fornecedor, razao_social, cnpj
        FROM fornecedor
        ORDER BY razao_social ASC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

async function createProduct(productData) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const insertCatalogSql = `
            INSERT INTO item_catalogo (nome, descricao, tipo_item, ativo)
            VALUES ($1, $2, 'PRODUTO', $3)
            RETURNING id_item
        `;
        const catalogResult = await client.query(insertCatalogSql, [
            productData.name,
            productData.description || null,
            productData.active !== undefined ? productData.active : true,
        ]);

        const newItemId = catalogResult.rows[0].id_item;

        const insertProductSql = `
            INSERT INTO produto (
                id_item,
                cod_barras,
                qtd_estoque,
                estoque_min,
                preco_custo,
                preco_venda,
                id_fornecedor
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7)
        `;
        await client.query(insertProductSql, [
            newItemId,
            productData.barcode || null,
            productData.stockQuantity,
            productData.minStock,
            productData.costPrice,
            productData.salePrice,
            productData.supplierId,
        ]);

        await client.query('COMMIT');
        return newItemId;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

async function updateProduct(itemId, productData) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const updateCatalogSql = `
            UPDATE item_catalogo
            SET nome = $1,
                descricao = $2,
                ativo = $3
            WHERE id_item = $4 AND tipo_item = 'PRODUTO'
            RETURNING id_item
        `;
        const catalogResult = await client.query(updateCatalogSql, [
            productData.name,
            productData.description || null,
            productData.active,
            itemId,
        ]);

        if (catalogResult.rowCount === 0) {
            await client.query('ROLLBACK');
            return false;
        }

        const updateProductSql = `
            UPDATE produto
            SET cod_barras = $1,
                qtd_estoque = $2,
                estoque_min = $3,
                preco_custo = $4,
                preco_venda = $5,
                id_fornecedor = $6
            WHERE id_item = $7
        `;
        await client.query(updateProductSql, [
            productData.barcode || null,
            productData.stockQuantity,
            productData.minStock,
            productData.costPrice,
            productData.salePrice,
            productData.supplierId,
            itemId,
        ]);

        await client.query('COMMIT');
        return true;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

async function deleteProduct(itemId) {
    // ON DELETE CASCADE on produto.id_item removes the specialization row automatically
    const sql = `
        DELETE FROM item_catalogo
        WHERE id_item = $1 AND tipo_item = 'PRODUTO'
    `;
    const result = await pool.query(sql, [itemId]);
    return result.rowCount > 0;
}

module.exports = {
    findAllProducts,
    findProductById,
    findAllSuppliers,
    createProduct,
    updateProduct,
    deleteProduct,
};