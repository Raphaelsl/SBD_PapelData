const express = require('express');
const customerRepository = require('../repositories/clienteRepository');

const router = express.Router();

function parseCustomerInput(body) {
    const name = (body.nome || '').trim();
    const taxId = (body.cpf_cnpj || '').trim();
    const phone = (body.telefone || '').trim();
    const email = (body.email || '').trim();

    const errors = [];

    if (!name) {
        errors.push('O nome do cliente é obrigatório.');
    } else if (name.length > 100) {
        errors.push('O nome do cliente deve ter no máximo 100 caracteres.');
    }

    if (taxId && taxId.length > 18) {
        errors.push('O CPF/CNPJ deve ter no máximo 18 caracteres.');
    }

    if (phone && phone.length > 20) {
        errors.push('O telefone deve ter no máximo 20 caracteres.');
    }

    if (email && (email.length > 100 || !email.includes('@'))) {
        errors.push('Informe um endereço de e-mail válido.');
    }

    return {
        errors,
        data: {
            name,
            taxId: taxId || null,
            phone: phone || null,
            email: email || null,
        },
    };
}

// GET /clientes - List customers with optional search filter
router.get('/', async (req, res, next) => {
    try {
        const search = req.query.busca || '';
        const customers = await customerRepository.findAllCustomers({ search });

        res.render('clientes/index', {
            customers,
            filters: { search },
            successMessage: req.query.sucesso || null,
            errorMessage: req.query.erro || null,
        });
    } catch (err) {
        next(err);
    }
});

// POST /clientes - Create a new customer
router.post('/', async (req, res, next) => {
    try {
        const { errors, data } = parseCustomerInput(req.body);
        if (errors.length > 0) {
            return res.redirect(`/clientes?erro=${encodeURIComponent(errors[0])}`);
        }

        await customerRepository.createCustomer(data);
        return res.redirect(
            `/clientes?sucesso=${encodeURIComponent('Cliente cadastrado com sucesso!')}`
        );
    } catch (err) {
        if (err.code === '23505') {
            return res.redirect(
                `/clientes?erro=${encodeURIComponent('Já existe um cliente cadastrado com este CPF/CNPJ.')}`
            );
        }
        return next(err);
    }
});

// GET /clientes/:id/editar - Render customer edit form
router.get('/:id/editar', async (req, res, next) => {
    try {
        const customerId = Number.parseInt(req.params.id, 10);
        if (Number.isNaN(customerId)) {
            return res.redirect('/clientes?erro=ID%20inv%C3%A1lido.');
        }

        const customer = await customerRepository.findCustomerById(customerId);
        if (!customer) {
            return res.redirect(
                `/clientes?erro=${encodeURIComponent('Cliente não encontrado.')}`
            );
        }

        return res.render('clientes/editar', {
            customer,
            errorMessage: req.query.erro || null,
        });
    } catch (err) {
        return next(err);
    }
});

// POST /clientes/:id/editar - Update customer data
router.post('/:id/editar', async (req, res, next) => {
    const customerId = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(customerId)) {
        return res.redirect('/clientes?erro=ID%20inv%C3%A1lido.');
    }

    try {
        const { errors, data } = parseCustomerInput(req.body);
        if (errors.length > 0) {
            return res.redirect(
                `/clientes/${customerId}/editar?erro=${encodeURIComponent(errors[0])}`
            );
        }

        const updated = await customerRepository.updateCustomer(customerId, data);
        if (!updated) {
            return res.redirect(
                `/clientes?erro=${encodeURIComponent('Cliente não encontrado para atualização.')}`
            );
        }

        return res.redirect(
            `/clientes?sucesso=${encodeURIComponent('Cliente atualizado com sucesso!')}`
        );
    } catch (err) {
        if (err.code === '23505') {
            return res.redirect(
                `/clientes/${customerId}/editar?erro=${encodeURIComponent('Já existe outro cliente cadastrado com este CPF/CNPJ.')}`
            );
        }
        return next(err);
    }
});

// POST /clientes/:id/excluir - Delete customer safely
router.post('/:id/excluir', async (req, res, next) => {
    try {
        const customerId = Number.parseInt(req.params.id, 10);
        if (Number.isNaN(customerId)) {
            return res.redirect('/clientes?erro=ID%20inv%C3%A1lido.');
        }

        await customerRepository.deleteCustomer(customerId);
        return res.redirect(
            `/clientes?sucesso=${encodeURIComponent('Cliente excluído com sucesso!')}`
        );
    } catch (err) {
        if (err.code === '23503') {
            return res.redirect(
                `/clientes?erro=${encodeURIComponent('Não é possível excluir este cliente pois ele possui Ordens de Serviço vinculadas na Gráfica Rápida.')}`
            );
        }
        return next(err);
    }
});

module.exports = router;