const express = require('express');
const productRepository = require('../repositories/produtoRepository');

const router = express.Router();

function parseProductInput(body) {
    const name = (body.nome || '').trim();
    const description = (body.descricao || '').trim();
    const barcode = (body.cod_barras || '').trim();
    const stockQuantity = Number.parseInt(body.qtd_estoque, 10);
    const minStock = Number.parseInt(body.estoque_min, 10);
    const costPrice = Number.parseFloat(body.preco_custo);
    const salePrice = Number.parseFloat(body.preco_venda);
    const supplierId = Number.parseInt(body.id_fornecedor, 10);
    const active = body.ativo === 'true' || body.ativo === 'on' || body.ativo === undefined;

    const errors = [];

    if (!name) {
        errors.push('O nome do produto é obrigatório.');
    }
    if (Number.isNaN(stockQuantity) || stockQuantity < 0) {
        errors.push('A quantidade em estoque deve ser um número inteiro maior ou igual a zero.');
    }
    if (Number.isNaN(minStock) || minStock < 0) {
        errors.push('O estoque mínimo deve ser um número inteiro maior ou igual a zero.');
    }
    if (Number.isNaN(costPrice) || costPrice < 0) {
        errors.push('O preço de custo deve ser um valor válido maior ou igual a zero.');
    }
    if (Number.isNaN(salePrice) || salePrice < 0) {
        errors.push('O preço de venda deve ser um valor válido maior ou igual a zero.');
    }
    if (Number.isNaN(supplierId) || supplierId <= 0) {
        errors.push('Selecione um fornecedor válido.');
    }

    return {
        errors,
        data: {
            name,
            description: description || null,
            barcode: barcode || null,
            stockQuantity,
            minStock,
            costPrice,
            salePrice,
            supplierId,
            active,
        },
    };
}

// GET /produtos - List products with search and low-stock filter
router.get('/', async (req, res, next) => {
    try {
        const search = req.query.busca || '';
        const lowStockOnly = req.query.estoque_baixo === '1';

        const [products, suppliers] = await Promise.all([
            productRepository.findAllProducts({ search, lowStockOnly }),
            productRepository.findAllSuppliers(),
        ]);

        res.render('produtos/index', {
            products,
            suppliers,
            filters: { search, lowStockOnly },
            successMessage: req.query.sucesso || null,
            errorMessage: req.query.erro || null,
        });
    } catch (err) {
        next(err);
    }
});

// POST /produtos - Create a new product
router.post('/', async (req, res, next) => {
    try {
        const { errors, data } = parseProductInput(req.body);
        if (errors.length > 0) {
            return res.redirect(`/produtos?erro=${encodeURIComponent(errors[0])}`);
        }

        await productRepository.createProduct(data);
        return res.redirect(
            `/produtos?sucesso=${encodeURIComponent('Produto cadastrado com sucesso!')}`
        );
    } catch (err) {
        if (err.code === '23505') {
            return res.redirect(
                `/produtos?erro=${encodeURIComponent('Já existe um produto cadastrado com este código de barras.')}`
            );
        }
        return next(err);
    }
});

// GET /produtos/:id/editar - Render edit form
router.get('/:id/editar', async (req, res, next) => {
    try {
        const itemId = Number.parseInt(req.params.id, 10);
        if (Number.isNaN(itemId)) {
            return res.redirect('/produtos?erro=ID%20inv%C3%A1lido.');
        }

        const [product, suppliers] = await Promise.all([
            productRepository.findProductById(itemId),
            productRepository.findAllSuppliers(),
        ]);

        if (!product) {
            return res.redirect(
                `/produtos?erro=${encodeURIComponent('Produto não encontrado.')}`
            );
        }

        return res.render('produtos/editar', {
            product,
            suppliers,
            errorMessage: req.query.erro || null,
        });
    } catch (err) {
        return next(err);
    }
});

// POST /produtos/:id/editar - Update product
router.post('/:id/editar', async (req, res, next) => {
    const itemId = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(itemId)) {
        return res.redirect('/produtos?erro=ID%20inv%C3%A1lido.');
    }

    try {
        // Explicit checkbox handling on edit form (unchecked checkbox is omitted in POST)
        const normalizedBody = {
            ...req.body,
            ativo: req.body.ativo ? 'true' : 'false',
        };
        const { errors, data } = parseProductInput(normalizedBody);
        data.active = normalizedBody.ativo === 'true';

        if (errors.length > 0) {
            return res.redirect(
                `/produtos/${itemId}/editar?erro=${encodeURIComponent(errors[0])}`
            );
        }

        const updated = await productRepository.updateProduct(itemId, data);
        if (!updated) {
            return res.redirect(
                `/produtos?erro=${encodeURIComponent('Produto não encontrado para atualização.')}`
            );
        }

        return res.redirect(
            `/produtos?sucesso=${encodeURIComponent('Produto atualizado com sucesso!')}`
        );
    } catch (err) {
        if (err.code === '23505') {
            return res.redirect(
                `/produtos/${itemId}/editar?erro=${encodeURIComponent('Já existe outro produto com este código de barras.')}`
            );
        }
        return next(err);
    }
});

// POST /produtos/:id/excluir - Delete product safely
router.post('/:id/excluir', async (req, res, next) => {
    try {
        const itemId = Number.parseInt(req.params.id, 10);
        if (Number.isNaN(itemId)) {
            return res.redirect('/produtos?erro=ID%20inv%C3%A1lido.');
        }

        await productRepository.deleteProduct(itemId);
        return res.redirect(
            `/produtos?sucesso=${encodeURIComponent('Produto excluído com sucesso!')}`
        );
    } catch (err) {
        if (err.code === '23503') {
            return res.redirect(
                `/produtos?erro=${encodeURIComponent('Não é possível excluir este produto pois ele já está vinculado a vendas ou listas escolares. Você pode editá-lo e marcá-lo como Inativo.')}`
            );
        }
        return next(err);
    }
});

module.exports = router;