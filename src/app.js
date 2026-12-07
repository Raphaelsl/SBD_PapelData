const path = require('path');
const express = require('express');
const indexRoutes = require('./routes/index');
const produtosRoutes = require('./routes/produtos');
const clientesRoutes = require('./routes/clientes');
const listasEscolaresRoutes = require('./routes/listasEscolares');
const ordensServicoRoutes = require('./routes/ordensServico');
const vendasRoutes = require('./routes/vendas');
const relatoriosRoutes = require('./routes/relatorios');

const app = express();
// View engine (EJS)
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Static assets
app.use(express.static(path.join(__dirname, 'public')));

// Body parsers (HTML form POST and JSON)
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Routes
app.use('/', indexRoutes);
app.use('/produtos', produtosRoutes);
app.use('/clientes', clientesRoutes);
app.use('/listas-escolares', listasEscolaresRoutes);
app.use('/ordens-servico', ordensServicoRoutes);
app.use('/vendas', vendasRoutes);
app.use('/relatorios', relatoriosRoutes);

// 404 handler
app.use((req, res) => {
    res.status(404).render('404');
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('[error]', err.message);
    res.status(500).render('error', {
        message: 'Não foi possível concluir a operação no banco de dados.',
    });
});
module.exports = app;