const express = require('express');
const path = require('path');
const cors = require('cors');
const session = require('express-session');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

const userRoute = require('./routes/user');
const paystackRoute = require('./routes/paystack');
const authRoute = require('./routes/auth');

dotenv.config();

const app = express();

// Middleware for parsing requests
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Session setup
app.use(session({
    secret: process.env.SESSION_SECRET || 'defaultSecretKey', // Use an environment variable for the secret
    resave: false,
    saveUninitialized: true,
    cookie: { secure: process.env.NODE_ENV === 'production' } // Secure cookies in production
}));

// Middleware to make messages available globally
app.use((req, res, next) => {
    res.locals.message = req.session.message || null;
    delete req.session.message;
    next();
});

// Middleware to allow static file serving and enable CORS
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

// Set EJS as the view engine
app.set('view engine', 'ejs');

// Connect to MongoDB
mongoose.connect(process.env.MONGODB_URL, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
})

// Authentication middleware
function isAuthenticated(req, res, next) {
    if (req.session && req.session.user) {
        return next();
    }
    res.redirect('/login');
}

// Routes

// Dashboard Route
app.get('/dashboard', isAuthenticated, (req, res) => {
    const user = req.session.user;
    const message = req.session.message || { message: 'Logged In', type: 'success' };
    req.session.message = null; // Clear message after displaying

    res.render('index', { user, message });
});

// Login Route
app.get('/login', (req, res) => {
    const user = req.session.user;
    if (user) {
        return res.redirect(req.get('Referer') || '/'); // Redirect to referer or root
    }
    res.render('login');
});

// Registration Route
app.get('/register', (req, res) => {
    const user = req.session.user;
    if (user) {
        return res.redirect(req.get('Referer') || '/dashboard'); // Redirect to referer or dashboard
    }
    res.render('register');
});

// Deposit Route
app.get('/deposit', isAuthenticated, (req, res) => {
    const user = req.session.user;
    const result = req.session.result || null;
    res.render('deposit', { user, result });
});

// Root ("/") Route
app.get('/', isAuthenticated, (req, res) => {
    const user = req.session.user;
    res.render('spin', { user });
});

// Add modularized routes
app.use('/users', userRoute);
app.use('/paystack', paystackRoute);
app.use(authRoute); // Add auth routes

// Error handling for undefined routes
app.use((req, res) => {
    res.status(404).render('404', { message: 'Page Not Found' });
});

app.listen();