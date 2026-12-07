const express = require('express');
const serviceOrderRepository = require('../repositories/ordemServicoRepository');
const customerRepository = require('../repositories/clienteRepository');

const router = express.Router();

// GET /ordens-servico - List service orders and catalog services
router.get('/', async (req, res, next) => {
    try {
        const statusFilter = req.query.status || '';

        const [serviceOrders, catalogServices, customers] = await Promise.all([
            serviceOrderRepository.findAllServiceOrders({ status: statusFilter }),
            serviceOrderRepository.findAllCatalogServices(),
            customerRepository.findAllCustomers(),
        ]);

        res.render('ordens-servico/index', {
            serviceOrders,
            catalogServices,
            customers,
            statuses: serviceOrderRepository.VALID_OS_STATUSES,
            filters: { status: statusFilter },
            successMessage: req.query.sucesso || null,
            errorMessage: req.query.erro || null,
        });
    } catch (err) {
        next(err);
    }
});

// POST /ordens-servico/servicos - Register a new print shop service in catalog
router.post('/servicos', async (req, res, next) => {
    try {
        const name = (req.body.nome || '').trim();
        const description = (req.body.descricao || '').trim();
        const basePrice = Number.parseFloat(req.body.preco_base_unid);
        const estimatedMinutes = req.body.tempo_min
            ? Number.parseInt(req.body.tempo_min, 10)
            : null;

        if (!name || name.length > 100) {
            return res.redirect(
                `/ordens-servico?erro=${encodeURIComponent('Informe um nome válido para o serviço (máx. 100 caracteres).')}`
            );
        }
        if (Number.isNaN(basePrice) || basePrice < 0) {
            return res.redirect(
                `/ordens-servico?erro=${encodeURIComponent('Informe um preço base válido maior ou igual a zero.')}`
            );
        }
        if (estimatedMinutes !== null && (Number.isNaN(estimatedMinutes) || estimatedMinutes <= 0)) {
            return res.redirect(
                `/ordens-servico?erro=${encodeURIComponent('O tempo estimado em minutos deve ser maior que zero.')}`
            );
        }

        await serviceOrderRepository.createCatalogService({
            name,
            description: description || null,
            basePrice,
            estimatedMinutes,
        });

        return res.redirect(
            `/ordens-servico?sucesso=${encodeURIComponent('Novo serviço cadastrado no catálogo da gráfica!')}`
        );
    } catch (err) {
        return next(err);
    }
});

// POST /ordens-servico - Open a new service order for a customer
router.post('/', async (req, res, next) => {
    try {
        const customerId = Number.parseInt(req.body.id_cliente, 10);
        const notes = (req.body.observacoes || '').trim();

        if (Number.isNaN(customerId) || customerId <= 0) {
            return res.redirect(
                `/ordens-servico?erro=${encodeURIComponent('Selecione um cliente válido para abrir a Ordem de Serviço.')}`
            );
        }
        if (notes.length > 255) {
            return res.redirect(
                `/ordens-servico?erro=${encodeURIComponent('As observações devem ter no máximo 255 caracteres.')}`
            );
        }

        const newOsId = await serviceOrderRepository.createServiceOrder({
            customerId,
            notes: notes || null,
        });

        return res.redirect(
            `/ordens-servico/${newOsId}?sucesso=${encodeURIComponent('Ordem de Serviço aberta! Adicione os serviços abaixo.')}`
        );
    } catch (err) {
        return next(err);
    }
});

// GET /ordens-servico/:id - View service order details, status and items
router.get('/:id', async (req, res, next) => {
    try {
        const osId = Number.parseInt(req.params.id, 10);
        if (Number.isNaN(osId)) {
            return res.redirect('/ordens-servico?erro=ID%20inv%C3%A1lido.');
        }

        const [serviceOrder, activeServices] = await Promise.all([
            serviceOrderRepository.findServiceOrderById(osId),
            serviceOrderRepository.findAllCatalogServices({ activeOnly: true }),
        ]);

        if (!serviceOrder) {
            return res.redirect(
                `/ordens-servico?erro=${encodeURIComponent('Ordem de Serviço não encontrada.')}`
            );
        }

        return res.render('ordens-servico/detalhe', {
            serviceOrder,
            activeServices,
            statuses: serviceOrderRepository.VALID_OS_STATUSES,
            successMessage: req.query.sucesso || null,
            errorMessage: req.query.erro || null,
        });
    } catch (err) {
        return next(err);
    }
});

// POST /ordens-servico/:id/itens - Add or update service item in OS
router.post('/:id/itens', async (req, res, next) => {
    const osId = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(osId)) {
        return res.redirect('/ordens-servico?erro=ID%20inv%C3%A1lido.');
    }

    try {
        const existingOs = await serviceOrderRepository.findServiceOrderById(osId);
        if (!existingOs) {
            return res.redirect(
                `/ordens-servico?erro=${encodeURIComponent('Ordem de Serviço não encontrada.')}`
            );
        }
        if (existingOs.status === 'CONCLUIDA' || existingOs.status === 'CANCELADA') {
            return res.redirect(
                `/ordens-servico/${osId}?erro=${encodeURIComponent('Não é permitido alterar serviços de uma OS concluída ou cancelada.')}`
            );
        }

        const serviceId = Number.parseInt(req.body.id_servico, 10);
        const quantity = Number.parseInt(req.body.qtd, 10);
        const appliedPrice = Number.parseFloat(req.body.preco_apli);
        const techSpec = (req.body.espec_tec || '').trim();

        if (Number.isNaN(serviceId) || serviceId <= 0) {
            return res.redirect(
                `/ordens-servico/${osId}?erro=${encodeURIComponent('Selecione um serviço válido.')}`
            );
        }
        if (Number.isNaN(quantity) || quantity <= 0) {
            return res.redirect(
                `/ordens-servico/${osId}?erro=${encodeURIComponent('A quantidade deve ser maior que zero.')}`
            );
        }
        if (Number.isNaN(appliedPrice) || appliedPrice < 0) {
            return res.redirect(
                `/ordens-servico/${osId}?erro=${encodeURIComponent('Informe um preço aplicado válido.')}`
            );
        }
        if (techSpec.length > 255) {
            return res.redirect(
                `/ordens-servico/${osId}?erro=${encodeURIComponent('A especificação técnica deve ter no máximo 255 caracteres.')}`
            );
        }

        await serviceOrderRepository.upsertServiceOrderItem({
            osId,
            serviceId,
            quantity,
            appliedPrice,
            techSpec: techSpec || null,
        });

        return res.redirect(
            `/ordens-servico/${osId}?sucesso=${encodeURIComponent('Serviço salvo e valor total da OS atualizado!')}`
        );
    } catch (err) {
        return next(err);
    }
});

// POST /ordens-servico/:id/itens/:idServico/remover - Remove service item from OS
router.post('/:id/itens/:idServico/remover', async (req, res, next) => {
    const osId = Number.parseInt(req.params.id, 10);
    const serviceId = Number.parseInt(req.params.idServico, 10);

    if (Number.isNaN(osId) || Number.isNaN(serviceId)) {
        return res.redirect('/ordens-servico?erro=ID%20inv%C3%A1lido.');
    }

    try {
        const existingOs = await serviceOrderRepository.findServiceOrderById(osId);
        if (!existingOs) {
            return res.redirect(
                `/ordens-servico?erro=${encodeURIComponent('Ordem de Serviço não encontrada.')}`
            );
        }
        if (existingOs.status === 'CONCLUIDA' || existingOs.status === 'CANCELADA') {
            return res.redirect(
                `/ordens-servico/${osId}?erro=${encodeURIComponent('Não é permitido remover serviços de uma OS concluída ou cancelada.')}`
            );
        }

        await serviceOrderRepository.removeServiceOrderItem(osId, serviceId);
        return res.redirect(
            `/ordens-servico/${osId}?sucesso=${encodeURIComponent('Serviço removido da OS.')}`
        );
    } catch (err) {
        return next(err);
    }
});

// POST /ordens-servico/:id/status - Update service order execution status
router.post('/:id/status', async (req, res, next) => {
    const osId = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(osId)) {
        return res.redirect('/ordens-servico?erro=ID%20inv%C3%A1lido.');
    }

    try {
        const newStatus = (req.body.status || '').trim();
        if (!serviceOrderRepository.VALID_OS_STATUSES.includes(newStatus)) {
            return res.redirect(
                `/ordens-servico/${osId}?erro=${encodeURIComponent('Status inválido.')}`
            );
        }

        await serviceOrderRepository.updateServiceOrderStatus(osId, newStatus);
        return res.redirect(
            `/ordens-servico/${osId}?sucesso=${encodeURIComponent('Status da Ordem de Serviço atualizado para ' + newStatus + '!')}`
        );
    } catch (err) {
        return next(err);
    }
});

module.exports = router;