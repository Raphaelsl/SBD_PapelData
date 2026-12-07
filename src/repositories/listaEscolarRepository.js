const { pool } = require('../db');

async function findAllSchoolLists({ schoolId = null } = {}) {
    const params = [];
    let whereClause = '';

    if (schoolId) {
        params.push(schoolId);
        whereClause = 'WHERE le.id_escola = $1';
    }

    const sql = `
        SELECT
            le.id_lista,
            le.id_escola,
            le.ano_letivo,
            le.serie_ano,
            e.nome_escola,
            e.cidade,
            COUNT(ile.id_item)::INT AS total_itens,
            COALESCE(
                SUM(
                    CASE
                        WHEN ile.obrigatorio = TRUE THEN ile.qtd_recomendada * p.preco_venda
                        ELSE 0
                    END
                ),
                0
            )::NUMERIC(10,2) AS orcamento_obrigatorio,
            COALESCE(
                SUM(ile.qtd_recomendada * p.preco_venda),
                0
            )::NUMERIC(10,2) AS orcamento_completo,
            COUNT(
                CASE
                    WHEN ile.id_item IS NOT NULL AND p.qtd_estoque < ile.qtd_recomendada THEN 1
                END
            )::INT AS itens_sem_estoque
        FROM lista_escolar le
        INNER JOIN escola e ON e.id_escola = le.id_escola
        LEFT JOIN item_lista_escolar ile ON ile.id_lista = le.id_lista
        LEFT JOIN produto p ON p.id_item = ile.id_item
        ${whereClause}
        GROUP BY le.id_lista, e.id_escola
        ORDER BY le.ano_letivo DESC, e.nome_escola ASC, le.serie_ano ASC
    `;

    const { rows } = await pool.query(sql, params);
    return rows;
}

async function findSchoolListById(listId) {
    const headerSql = `
        SELECT
            le.id_lista,
            le.id_escola,
            le.ano_letivo,
            le.serie_ano,
            e.nome_escola,
            e.cidade
        FROM lista_escolar le
        INNER JOIN escola e ON e.id_escola = le.id_escola
        WHERE le.id_lista = $1
    `;
    const headerResult = await pool.query(headerSql, [listId]);
    if (headerResult.rows.length === 0) {
        return null;
    }

    const itemsSql = `
        SELECT
            ile.id_lista,
            ile.id_item,
            ile.qtd_recomendada,
            ile.obrigatorio,
            ic.nome AS produto_nome,
            p.cod_barras,
            p.preco_venda,
            p.qtd_estoque,
            (ile.qtd_recomendada * p.preco_venda)::NUMERIC(10,2) AS subtotal_item,
            (p.qtd_estoque >= ile.qtd_recomendada) AS estoque_suficiente
        FROM item_lista_escolar ile
        INNER JOIN produto p ON p.id_item = ile.id_item
        INNER JOIN item_catalogo ic ON ic.id_item = p.id_item
        WHERE ile.id_lista = $1
        ORDER BY ile.obrigatorio DESC, ic.nome ASC
    `;
    const itemsResult = await pool.query(itemsSql, [listId]);

    return {
        ...headerResult.rows[0],
        items: itemsResult.rows,
    };
}

async function findAllSchools() {
    const sql = `
        SELECT id_escola, nome_escola, cidade
        FROM escola
        ORDER BY nome_escola ASC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

async function createSchool({ name, city }) {
    const sql = `
        INSERT INTO escola (nome_escola, cidade)
        VALUES ($1, $2)
        RETURNING id_escola
    `;
    const { rows } = await pool.query(sql, [name, city || null]);
    return rows[0].id_escola;
}

async function createSchoolList({ schoolId, academicYear, grade }) {
    const sql = `
        INSERT INTO lista_escolar (id_escola, ano_letivo, serie_ano)
        VALUES ($1, $2, $3)
        RETURNING id_lista
    `;
    const { rows } = await pool.query(sql, [schoolId, academicYear, grade]);
    return rows[0].id_lista;
}

async function deleteSchoolList(listId) {
    const sql = `
        DELETE FROM lista_escolar
        WHERE id_lista = $1
    `;
    const result = await pool.query(sql, [listId]);
    return result.rowCount > 0;
}

async function findActiveProductsForSelection() {
    const sql = `
        SELECT
            ic.id_item,
            ic.nome,
            p.preco_venda,
            p.qtd_estoque
        FROM item_catalogo ic
        INNER JOIN produto p ON p.id_item = ic.id_item
        WHERE ic.tipo_item = 'PRODUTO' AND ic.ativo = TRUE
        ORDER BY ic.nome ASC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

async function upsertSchoolListItem({ listId, itemId, recommendedQty, mandatory }) {
    const sql = `
        INSERT INTO item_lista_escolar (id_lista, id_item, qtd_recomendada, obrigatorio)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (id_lista, id_item)
        DO UPDATE SET
            qtd_recomendada = EXCLUDED.qtd_recomendada,
            obrigatorio = EXCLUDED.obrigatorio
    `;
    await pool.query(sql, [listId, itemId, recommendedQty, mandatory]);
}

async function removeSchoolListItem(listId, itemId) {
    const sql = `
        DELETE FROM item_lista_escolar
        WHERE id_lista = $1 AND id_item = $2
    `;
    const result = await pool.query(sql, [listId, itemId]);
    return result.rowCount > 0;
}

module.exports = {
    findAllSchoolLists,
    findSchoolListById,
    findAllSchools,
    createSchool,
    createSchoolList,
    deleteSchoolList,
    findActiveProductsForSelection,
    upsertSchoolListItem,
    removeSchoolListItem,
};