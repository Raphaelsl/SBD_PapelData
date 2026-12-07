const express = require('express');
const saleRepository = require('../repositories/vendaRepository');
const customerRepository = require('../repositories/clienteRepository');

const router = express.Router();

function parseCartItems(body) {
    const rawIds = body.id_item
        ? Array.isArray(body.id_item)
            ? body.id_item
            : [body.id_item]
        : [];
    const rawQtys = body.qtd
        ? Array.isArray(body.qtd)
            ? body.qtd
            : [body.qtd]
        : [];

    if (rawIds.length === 0 || rawIds.length !== rawQtys.length) {
        return { error: 'Adicione pelo menos um item válido ao carrinho da venda.' };
    }

    const items = [];
    for (let i = 0; i < rawIds.length; i += 1) {
        const itemId = Number.parseInt(rawIds[i], 10);
        const quantity = Number.parseInt(rawQtys[i], 10);

        if (Number.isNaN(itemId) || itemId <= 0 || Number.isNaN(quantity) || quantity <= 0) {
            return { error: 'Todos os itens do carrinho devem ter código e quantidade maiores que zero.' };
        }
        items.push({ itemId, quantity });
    }

    return { items };
}

// GET /vendas - List sales history
router.get('/', async (req, res, next) => {
    try {
        const sales = await saleRepository.findAllSales();
        res.render('vendas/index', {
            sales,
            successMessage: req.query.sucesso || null,
            errorMessage: req.query.erro || null,
        });
    } catch (err) {
        next(err);
    }
});

// GET /vendas/nova - Render POS (New Sale) screen
router.get('/nova', async (req, res, next) => {
    try {
        const [catalogItems, customers] = await Promise.all([
            saleRepository.findSellableCatalogItems(),
            customerRepository.findAllCustomers(),
        ]);

        res.render('vendas/nova', {
            catalogItems,
            customers,
            paymentMethods: saleRepository.VALID_PAYMENT_METHODS,
            errorMessage: req.query.erro || null,
        });
    } catch (err) {
        next(err);
    }
});

// POST /vendas - Execute ACID sale transaction with stock deduction
router.post('/', async (req, res, next) => {
    try {
        const rawCustomerId = (req.body.id_cliente || '').trim();
        const customerId = rawCustomerId ? Number.parseInt(rawCustomerId, 10) : null;
        const paymentMethod = (req.body.forma_pagamento || '').trim();

        if (rawCustomerId && (Number.isNaN(customerId) || customerId <= 0)) {
            return res.redirect(
                `/vendas/nova?erro=${encodeURIComponent('Cliente selecionado é inválido.')}`
            );
        }

        if (!saleRepository.VALID_PAYMENT_METHODS.includes(paymentMethod)) {
            return res.redirect(
                `/vendas/nova?erro=${encodeURIComponent('Selecione uma forma de pagamento válida.')}`
            );
        }

        const { error, items } = parseCartItems(req.body);
        if (error) {
            return res.redirect(`/vendas/nova?erro=${encodeURIComponent(error)}`);
        }

        const newSaleId = await saleRepository.createSaleTransaction({
            customerId,
            paymentMethod,
            items,
        });

        return res.redirect(
            `/vendas/${newSaleId}?sucesso=${encodeURIComponent('Venda registrada com sucesso e estoque atualizado!')}`
        );
    } catch (err) {
        if (err instanceof saleRepository.SaleBusinessError) {
            return res.redirect(`/vendas/nova?erro=${encodeURIComponent(err.message)}`);
        }
        return next(err);
    }
});

// GET /vendas/:id - Sale receipt / details
router.get('/:id', async (req, res, next) => {
    try {
        const saleId = Number.parseInt(req.params.id, 10);
        if (Number.isNaN(saleId)) {
            return res.redirect('/vendas?erro=ID%20inv%C3%A1lido.');
        }

        const sale = await saleRepository.findSaleById(saleId);
        if (!sale) {
            return res.redirect(
                `/vendas?erro=${encodeURIComponent('Venda não encontrada.')}`
            );
        }

        return res.render('vendas/detalhe', {
            sale,
            successMessage: req.query.sucesso || null,
        });
    } catch (err) {
        return next(err);
    }
});

module.exports = router;