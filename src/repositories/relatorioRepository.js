const { pool } = require('../db');

// 1. Stock replenishment alert: products below minimum stock with supplier contact and estimated restock cost
async function getLowStockReplenishmentReport() {
    const sql = `
        SELECT
            ic.id_item,
            ic.nome AS produto_nome,
            p.cod_barras,
            p.qtd_estoque,
            p.estoque_min,
            (p.estoque_min - p.qtd_estoque) AS deficit_unidades,
            p.preco_custo,
            ((p.estoque_min - p.qtd_estoque) * p.preco_custo)::NUMERIC(10,2) AS custo_reposicao,
            f.razao_social AS fornecedor_nome,
            f.telefone AS fornecedor_telefone,
            f.email AS fornecedor_email
        FROM produto p
        INNER JOIN item_catalogo ic ON ic.id_item = p.id_item
        INNER JOIN fornecedor f ON f.id_fornecedor = p.id_fornecedor
        WHERE ic.ativo = TRUE
          AND p.qtd_estoque < p.estoque_min
        ORDER BY deficit_unidades DESC, custo_reposicao DESC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

// 2. Top-selling catalog items in POS (GROUP BY + HAVING + aggregations)
async function getTopSellingItemsReport() {
    const sql = `
        SELECT
            ic.id_item,
            ic.nome AS item_nome,
            ic.tipo_item,
            COUNT(DISTINCT iv.id_venda)::INT AS qtd_vendas,
            SUM(iv.qtd)::INT AS total_unidades_vendidas,
            SUM(iv.subtotal)::NUMERIC(10,2) AS receita_gerada
        FROM item_venda iv
        INNER JOIN item_catalogo ic ON ic.id_item = iv.id_item
        GROUP BY ic.id_item, ic.nome, ic.tipo_item
        HAVING SUM(iv.qtd) > 0
        ORDER BY total_unidades_vendidas DESC, receita_gerada DESC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

// 3. Consolidated revenue by business category/channel (CTE + UNION ALL + GROUP BY)
async function getRevenueByChannelReport() {
    const sql = `
        WITH canais_receita AS (
            SELECT
                CASE
                    WHEN ic.tipo_item = 'PRODUTO' THEN 'Papelaria (Produtos no PDV)'
                    ELSE 'Serviços Rápidos no Balcão (PDV)'
                END AS canal,
                iv.id_venda AS id_operacao,
                iv.subtotal AS valor
            FROM item_venda iv
            INNER JOIN item_catalogo ic ON ic.id_item = iv.id_item

            UNION ALL

            SELECT
                'Gráfica Rápida (OS Concluídas)' AS canal,
                os.id_os AS id_operacao,
                os.valor_total AS valor
            FROM ordem_servico os
            WHERE os.status = 'CONCLUIDA'
        )
        SELECT
            canal,
            COUNT(DISTINCT id_operacao)::INT AS total_operacoes,
            COALESCE(SUM(valor), 0)::NUMERIC(10,2) AS faturamento_total
        FROM canais_receita
        GROUP BY canal
        ORDER BY faturamento_total DESC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

// 4. POS revenue breakdown by payment method with average ticket (AVG)
async function getRevenueByPaymentMethodReport() {
    const sql = `
        SELECT
            forma_pagamento,
            COUNT(*)::INT AS qtd_transacoes,
            SUM(valor_total)::NUMERIC(10,2) AS faturamento_total,
            AVG(valor_total)::NUMERIC(10,2) AS ticket_medio
        FROM venda
        GROUP BY forma_pagamento
        ORDER BY faturamento_total DESC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

// 5. Top customers combining POS purchases and completed Print Shop service orders
async function getTopCustomersReport() {
    const sql = `
        WITH vendas_por_cliente AS (
            SELECT
                id_cliente,
                COUNT(*)::INT AS qtd_vendas,
                COALESCE(SUM(valor_total), 0)::NUMERIC(10,2) AS total_em_vendas
            FROM venda
            WHERE id_cliente IS NOT NULL
            GROUP BY id_cliente
        ),
        os_por_cliente AS (
            SELECT
                id_cliente,
                COUNT(*)::INT AS qtd_os_concluidas,
                COALESCE(SUM(valor_total), 0)::NUMERIC(10,2) AS total_em_os
            FROM ordem_servico
            WHERE status = 'CONCLUIDA'
            GROUP BY id_cliente
        )
        SELECT
            c.id_cliente,
            c.nome,
            c.cpf_cnpj,
            COALESCE(vc.qtd_vendas, 0) AS qtd_vendas,
            COALESCE(oc.qtd_os_concluidas, 0) AS qtd_os_concluidas,
            COALESCE(vc.total_em_vendas, 0)::NUMERIC(10,2) AS total_em_vendas,
            COALESCE(oc.total_em_os, 0)::NUMERIC(10,2) AS total_em_os,
            (COALESCE(vc.total_em_vendas, 0) + COALESCE(oc.total_em_os, 0))::NUMERIC(10,2) AS receita_total_cliente
        FROM cliente c
        LEFT JOIN vendas_por_cliente vc ON vc.id_cliente = c.id_cliente
        LEFT JOIN os_por_cliente oc ON oc.id_cliente = c.id_cliente
        WHERE COALESCE(vc.total_em_vendas, 0) + COALESCE(oc.total_em_os, 0) > 0
        ORDER BY receita_total_cliente DESC
    `;
    const { rows } = await pool.query(sql);
    return rows;
}

module.exports = {
    getLowStockReplenishmentReport,
    getTopSellingItemsReport,
    getRevenueByChannelReport,
    getRevenueByPaymentMethodReport,
    getTopCustomersReport,
};