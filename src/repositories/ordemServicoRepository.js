const { pool } = require('../db');

const VALID_OS_STATUSES = ['ABERTA', 'EM_EXECUCAO', 'CONCLUIDA', 'CANCELADA'];

async function findAllServiceOrders({ status = '' } = {}) {
    const params = [];
    let whereClause = '';

    if (status && VALID_OS_STATUSES.includes(status)) {
        params.push(status);
        whereClause = 'WHERE os.status = $1';
    }

    const sql = `
        SELECT
            os.id_os,
            os.id_cliente,
            os.data_abertura,
            os.data_encerra,
            os.status,
            os.valor_total,
            os.observacoes,
            c.nome AS cliente_nome,
            c.telefone AS cliente_telefone,
            COUNT(ios.id_servico)::INT AS total_servicos
        FROM ordem_servico os
        INNER JOIN cliente c ON c.id_cliente = os.id_cliente
        LEFT JOIN item_ordem_servico ios ON ios.id_os = os.id_os
        ${whereClause}
        GROUP BY os.id_os, c.id_cliente
        ORDER BY
            CASE os.status
                WHEN 'EM_EXECUCAO' THEN 1
                WHEN 'ABERTA' THEN 2
                WHEN 'CONCLUIDA' THEN 3
                ELSE 4
            END,
            os.data_abertura DESC
    `;

    const { rows } = await pool.query(sql, params);
    return rows;
}

async function findServiceOrderById(osId) {
    const headerSql = `
        SELECT
            os.id_os,
            os.id_cliente,
            os.data_abertura,
            os.data_encerra,
            os.status,
            os.valor_total,
            os.observacoes,
            c.nome AS cliente_nome,
            c.cpf_cnpj AS cliente_cpf_cnpj,
            c.telefone AS cliente_telefone,
            c.email AS cliente_email
        FROM ordem_servico os
        INNER JOIN cliente c ON c.id_cliente = os.id_cliente
        WHERE os.id_os = $1
    `;
    const headerResult = await pool.query(headerSql, [osId]);
    if (headerResult.rows.length === 0) {
        return null;
    }

    const itemsSql = `
        SELECT
            ios.id_os,
            ios.id_servico,
            ios.qtd,
            ios.preco_apli,
            ios.espec_tec,
            ic.nome AS servico_nome,
            s.preco_base_unid,
            s.tempo_min,
            (ios.qtd * ios.preco_apli)::NUMERIC(10,2) AS subtotal_item
        FROM item_ordem_servico ios
        INNER JOIN servico s ON s.id_item = ios.id_servico
        INNER JOIN item_catalogo ic ON ic.id_item = s.id_item
        WHERE ios.id_os = $1
        ORDER BY ic.nome ASC
    `;
    const itemsResult = await pool.query(itemsSql, [osId]);

    return {
        ...headerResult.rows[0],
        items: itemsResult.rows,
    };
}

async function findAllCatalogServices({ activeOnly = false } = {}) {
    const whereExtra = activeOnly ? 'AND ic.ativo = TRUE' : '';
    const sql = `
        SELECT
            ic.id_item,
            ic.nome,
            ic.descricao,
            ic.ativo,
            s.preco_base_unid,
            s.tempo_min
        FROM item_catalogo ic
        INNER JOIN servico s ON s.id_item = ic.id_item
        WHERE ic.tipo_item = 'SERVICO' ${whereExtra}
        ORDER BY ic.nome ASC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

async function createCatalogService({ name, description, basePrice, estimatedMinutes }) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const insertCatalogSql = `
            INSERT INTO item_catalogo (nome, descricao, tipo_item, ativo)
            VALUES ($1, $2, 'SERVICO', TRUE)
            RETURNING id_item
        `;
        const catalogResult = await client.query(insertCatalogSql, [
            name,
            description || null,
        ]);
        const newServiceId = catalogResult.rows[0].id_item;

        const insertServiceSql = `
            INSERT INTO servico (id_item, preco_base_unid, tempo_min)
            VALUES ($1, $2, $3)
        `;
        await client.query(insertServiceSql, [
            newServiceId,
            basePrice,
            estimatedMinutes || null,
        ]);

        await client.query('COMMIT');
        return newServiceId;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

async function createServiceOrder({ customerId, notes }) {
    const sql = `
        INSERT INTO ordem_servico (id_cliente, status, valor_total, observacoes)
        VALUES ($1, 'ABERTA', 0.00, $2)
        RETURNING id_os
    `;
    const { rows } = await pool.query(sql, [customerId, notes || null]);
    return rows[0].id_os;
}

async function recalculateServiceOrderTotal(client, osId) {
    const sql = `
        UPDATE ordem_servico
        SET valor_total = (
            SELECT COALESCE(SUM(qtd * preco_apli), 0)::NUMERIC(10,2)
            FROM item_ordem_servico
            WHERE id_os = $1
        )
        WHERE id_os = $1
    `;
    await client.query(sql, [osId]);
}

async function upsertServiceOrderItem({ osId, serviceId, quantity, appliedPrice, techSpec }) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const upsertSql = `
            INSERT INTO item_ordem_servico (id_os, id_servico, qtd, preco_apli, espec_tec)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (id_os, id_servico)
            DO UPDATE SET
                qtd = EXCLUDED.qtd,
                preco_apli = EXCLUDED.preco_apli,
                espec_tec = EXCLUDED.espec_tec
        `;
        await client.query(upsertSql, [
            osId,
            serviceId,
            quantity,
            appliedPrice,
            techSpec || null,
        ]);

        await recalculateServiceOrderTotal(client, osId);

        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

async function removeServiceOrderItem(osId, serviceId) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const deleteSql = `
            DELETE FROM item_ordem_servico
            WHERE id_os = $1 AND id_servico = $2
        `;
        await client.query(deleteSql, [osId, serviceId]);

        await recalculateServiceOrderTotal(client, osId);

        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

async function updateServiceOrderStatus(osId, newStatus) {
    const sql = `
        UPDATE ordem_servico
        SET status = $1::VARCHAR(25),
            data_encerra = CASE
                WHEN $1::VARCHAR(25) IN ('CONCLUIDA', 'CANCELADA') THEN CURRENT_DATE
                ELSE NULL
            END
        WHERE id_os = $2
        RETURNING id_os
    `;
    const result = await pool.query(sql, [newStatus, osId]);
    return result.rowCount > 0;
}

module.exports = {
    VALID_OS_STATUSES,
    findAllServiceOrders,
    findServiceOrderById,
    findAllCatalogServices,
    createCatalogService,
    createServiceOrder,
    upsertServiceOrderItem,
    removeServiceOrderItem,
    updateServiceOrderStatus,
};