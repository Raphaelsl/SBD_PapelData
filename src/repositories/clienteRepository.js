const { pool } = require('../db');

async function findAllCustomers({ search = '' } = {}) {
    const params = [];
    let whereClause = '';

    if (search && search.trim() !== '') {
        params.push(`%${search.trim()}%`);
        whereClause = `
            WHERE c.nome ILIKE $1
               OR COALESCE(c.cpf_cnpj, '') ILIKE $1
               OR COALESCE(c.email, '') ILIKE $1
        `;
    }

    const sql = `
        SELECT
            c.id_cliente,
            c.nome,
            c.cpf_cnpj,
            c.telefone,
            c.email,
            c.data_cadastro,
            (SELECT COUNT(*)::INT FROM venda v WHERE v.id_cliente = c.id_cliente) AS total_vendas,
            (SELECT COUNT(*)::INT FROM ordem_servico os WHERE os.id_cliente = c.id_cliente) AS total_os
        FROM cliente c
        ${whereClause}
        ORDER BY c.id_cliente ASC
    `;

    const { rows } = await pool.query(sql, params);
    return rows;
}

async function findCustomerById(customerId) {
    const sql = `
        SELECT
            id_cliente,
            nome,
            cpf_cnpj,
            telefone,
            email,
            data_cadastro
        FROM cliente
        WHERE id_cliente = $1
    `;
    const { rows } = await pool.query(sql, [customerId]);
    return rows[0] || null;
}

async function createCustomer(customerData) {
    const sql = `
        INSERT INTO cliente (nome, cpf_cnpj, telefone, email)
        VALUES ($1, $2, $3, $4)
        RETURNING id_cliente
    `;
    const { rows } = await pool.query(sql, [
        customerData.name,
        customerData.taxId || null,
        customerData.phone || null,
        customerData.email || null,
    ]);
    return rows[0].id_cliente;
}

async function updateCustomer(customerId, customerData) {
    const sql = `
        UPDATE cliente
        SET nome = $1,
            cpf_cnpj = $2,
            telefone = $3,
            email = $4
        WHERE id_cliente = $5
        RETURNING id_cliente
    `;
    const result = await pool.query(sql, [
        customerData.name,
        customerData.taxId || null,
        customerData.phone || null,
        customerData.email || null,
        customerId,
    ]);
    return result.rowCount > 0;
}

async function deleteCustomer(customerId) {
    const sql = `
        DELETE FROM cliente
        WHERE id_cliente = $1
    `;
    const result = await pool.query(sql, [customerId]);
    return result.rowCount > 0;
}

module.exports = {
    findAllCustomers,
    findCustomerById,
    createCustomer,
    updateCustomer,
    deleteCustomer,
};