const express = require('express');
const schoolListRepository = require('../repositories/listaEscolarRepository');

const router = express.Router();

// GET /listas-escolares - List all school supply lists with calculated budgets
router.get('/', async (req, res, next) => {
    try {
        const selectedSchoolId = req.query.id_escola
            ? Number.parseInt(req.query.id_escola, 10)
            : null;

        const [lists, schools] = await Promise.all([
            schoolListRepository.findAllSchoolLists({
                schoolId: Number.isNaN(selectedSchoolId) ? null : selectedSchoolId,
            }),
            schoolListRepository.findAllSchools(),
        ]);

        res.render('listas-escolares/index', {
            lists,
            schools,
            filters: {
                schoolId: Number.isNaN(selectedSchoolId) ? '' : selectedSchoolId || '',
            },
            successMessage: req.query.sucesso || null,
            errorMessage: req.query.erro || null,
        });
    } catch (err) {
        next(err);
    }
});

// POST /listas-escolares/escolas - Quick registration of a new school
router.post('/escolas', async (req, res, next) => {
    try {
        const name = (req.body.nome_escola || '').trim();
        const city = (req.body.cidade || '').trim();

        if (!name || name.length > 100) {
            return res.redirect(
                `/listas-escolares?erro=${encodeURIComponent('Informe um nome válido para a escola (máx. 100 caracteres).')}`
            );
        }

        await schoolListRepository.createSchool({ name, city: city || null });
        return res.redirect(
            `/listas-escolares?sucesso=${encodeURIComponent('Escola cadastrada com sucesso!')}`
        );
    } catch (err) {
        return next(err);
    }
});

// POST /listas-escolares - Create a new school list and redirect to its items page
router.post('/', async (req, res, next) => {
    try {
        const schoolId = Number.parseInt(req.body.id_escola, 10);
        const academicYear = Number.parseInt(req.body.ano_letivo, 10);
        const grade = (req.body.serie_ano || '').trim();

        if (Number.isNaN(schoolId) || schoolId <= 0) {
            return res.redirect(
                `/listas-escolares?erro=${encodeURIComponent('Selecione uma escola válida.')}`
            );
        }
        if (Number.isNaN(academicYear) || academicYear < 2020 || academicYear > 2100) {
            return res.redirect(
                `/listas-escolares?erro=${encodeURIComponent('Informe um ano letivo válido.')}`
            );
        }
        if (!grade || grade.length > 50) {
            return res.redirect(
                `/listas-escolares?erro=${encodeURIComponent('Informe a série/ano da lista (máx. 50 caracteres).')}`
            );
        }

        const newListId = await schoolListRepository.createSchoolList({
            schoolId,
            academicYear,
            grade,
        });

        return res.redirect(
            `/listas-escolares/${newListId}?sucesso=${encodeURIComponent('Lista criada! Adicione os materiais abaixo.')}`
        );
    } catch (err) {
        return next(err);
    }
});

// GET /listas-escolares/:id - View school list budget, stock availability and manage items
router.get('/:id', async (req, res, next) => {
    try {
        const listId = Number.parseInt(req.params.id, 10);
        if (Number.isNaN(listId)) {
            return res.redirect('/listas-escolares?erro=ID%20inv%C3%A1lido.');
        }

        const [schoolList, products] = await Promise.all([
            schoolListRepository.findSchoolListById(listId),
            schoolListRepository.findActiveProductsForSelection(),
        ]);

        if (!schoolList) {
            return res.redirect(
                `/listas-escolares?erro=${encodeURIComponent('Lista escolar não encontrada.')}`
            );
        }

        const summary = schoolList.items.reduce(
            (acc, item) => {
                const subtotal = Number(item.subtotal_item);
                acc.fullBudget += subtotal;
                if (item.obrigatorio) {
                    acc.mandatoryBudget += subtotal;
                } else {
                    acc.optionalBudget += subtotal;
                }
                if (!item.estoque_suficiente) {
                    acc.missingStockCount += 1;
                }
                return acc;
            },
            { mandatoryBudget: 0, optionalBudget: 0, fullBudget: 0, missingStockCount: 0 }
        );

        return res.render('listas-escolares/detalhe', {
            schoolList,
            products,
            summary,
            successMessage: req.query.sucesso || null,
            errorMessage: req.query.erro || null,
        });
    } catch (err) {
        return next(err);
    }
});

// POST /listas-escolares/:id/itens - Add or update an item in the school list
router.post('/:id/itens', async (req, res, next) => {
    const listId = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(listId)) {
        return res.redirect('/listas-escolares?erro=ID%20inv%C3%A1lido.');
    }

    try {
        const itemId = Number.parseInt(req.body.id_item, 10);
        const recommendedQty = Number.parseInt(req.body.qtd_recomendada, 10);
        const mandatory = req.body.obrigatorio === 'true' || req.body.obrigatorio === 'on';

        if (Number.isNaN(itemId) || itemId <= 0) {
            return res.redirect(
                `/listas-escolares/${listId}?erro=${encodeURIComponent('Selecione um produto válido.')}`
            );
        }
        if (Number.isNaN(recommendedQty) || recommendedQty <= 0) {
            return res.redirect(
                `/listas-escolares/${listId}?erro=${encodeURIComponent('A quantidade recomendada deve ser maior que zero.')}`
            );
        }

        await schoolListRepository.upsertSchoolListItem({
            listId,
            itemId,
            recommendedQty,
            mandatory,
        });

        return res.redirect(
            `/listas-escolares/${listId}?sucesso=${encodeURIComponent('Item salvo na lista escolar!')}`
        );
    } catch (err) {
        return next(err);
    }
});

// POST /listas-escolares/:id/itens/:idItem/remover - Remove item from list
router.post('/:id/itens/:idItem/remover', async (req, res, next) => {
    const listId = Number.parseInt(req.params.id, 10);
    const itemId = Number.parseInt(req.params.idItem, 10);

    if (Number.isNaN(listId) || Number.isNaN(itemId)) {
        return res.redirect('/listas-escolares?erro=ID%20inv%C3%A1lido.');
    }

    try {
        await schoolListRepository.removeSchoolListItem(listId, itemId);
        return res.redirect(
            `/listas-escolares/${listId}?sucesso=${encodeURIComponent('Item removido da lista.')}`
        );
    } catch (err) {
        return next(err);
    }
});

// POST /listas-escolares/:id/excluir - Delete entire school list
router.post('/:id/excluir', async (req, res, next) => {
    try {
        const listId = Number.parseInt(req.params.id, 10);
        if (Number.isNaN(listId)) {
            return res.redirect('/listas-escolares?erro=ID%20inv%C3%A1lido.');
        }

        await schoolListRepository.deleteSchoolList(listId);
        return res.redirect(
            `/listas-escolares?sucesso=${encodeURIComponent('Lista escolar excluída com sucesso!')}`
        );
    } catch (err) {
        return next(err);
    }
});

module.exports = router;