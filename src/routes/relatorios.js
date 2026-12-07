const express = require('express');
const reportRepository = require('../repositories/relatorioRepository');

const router = express.Router();

// GET /relatorios - Executive analytical SQL dashboard
router.get('/', async (req, res, next) => {
    try {
        const [
            lowStockItems,
            topSellingItems,
            revenueByChannel,
            revenueByPayment,
            topCustomers,
        ] = await Promise.all([
            reportRepository.getLowStockReplenishmentReport(),
            reportRepository.getTopSellingItemsReport(),
            reportRepository.getRevenueByChannelReport(),
            reportRepository.getRevenueByPaymentMethodReport(),
            reportRepository.getTopCustomersReport(),
        ]);

        const totalConsolidatedRevenue = revenueByChannel.reduce(
            (sum, row) => sum + Number(row.faturamento_total),
            0
        );

        const totalRestockCost = lowStockItems.reduce(
            (sum, row) => sum + Number(row.custo_reposicao),
            0
        );

        res.render('relatorios/index', {
            lowStockItems,
            topSellingItems,
            revenueByChannel,
            revenueByPayment,
            topCustomers,
            kpis: {
                totalConsolidatedRevenue,
                lowStockCount: lowStockItems.length,
                totalRestockCost,
            },
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;