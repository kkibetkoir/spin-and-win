const express = require('express');
const path = require('path');
const session = require('express-session');
const dotenv = require('dotenv');
const { createClient } = require('@supabase/supabase-js');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const axios = require('axios');

dotenv.config();

const app = express();

// Supabase client with service role (bypasses RLS)
const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
        auth: {
            autoRefreshToken: false,
            persistSession: false
        }
    }
);

// Verify service role key is set
if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('ERROR: SUPABASE_SERVICE_ROLE_KEY is not set!');
}

// Payment API base URL (Rise Payment API)
const PAYMENT_API_BASE = 'https://powerful-flexibility-production-989e.up.railway.app';

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
// Trust proxy for secure cookies behind reverse proxy
app.set('trust proxy', 1);

app.use(session({
    secret: process.env.SESSION_SECRET || 'spin-royale-secret-2024',
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        httpOnly: true,
        maxAge: 12 * 60 * 60 * 1000 // 12 hours
    },
    name: 'spinroyale.sid' // Custom session cookie name
}));

// Static files
app.use(express.static(path.join(__dirname, 'public')));
app.set('view engine', 'ejs');

// Auth middleware
function isAuthenticated(req, res, next) {
    if (req.session && req.session.user) {
        return next();
    }
    res.redirect('/login');
}

// Flash message middleware
app.use((req, res, next) => {
    res.locals.message = req.session.message || null;
    delete req.session.message;
    next();
});

// =====================
// PAGE ROUTES
// =====================

// Home - Game Page
app.get('/', isAuthenticated, async (req, res) => {
    try {
        const { data: user } = await supabase
            .from('users')
            .select('id, email, phone, first_name, last_name, balance, is_activated, created_at')
            .eq('id', req.session.user.id)
            .single();

        if (user) {
            req.session.user = { ...req.session.user, ...user };
        }

        res.render('spin', { user: req.session.user });
    } catch (err) {
        res.render('spin', { user: req.session.user });
    }
});

// Login Page
app.get('/login', (req, res) => {
    if (req.session.user) {
        return res.redirect('/');
    }
    res.render('login', { message: null });
});

// Register Page
app.get('/register', (req, res) => {
    if (req.session.user) {
        return res.redirect('/');
    }
    res.render('register', { message: null });
});

// Dashboard
app.get('/dashboard', isAuthenticated, async (req, res) => {
    try {
        const { data: user } = await supabase
            .from('users')
            .select('id, email, phone, first_name, last_name, balance, is_activated, created_at')
            .eq('id', req.session.user.id)
            .single();

        if (user) {
            req.session.user = { ...req.session.user, ...user };
        }

        res.render('index', { user: req.session.user, message: req.session.message || null });
    } catch (err) {
        res.render('index', { user: req.session.user, message: null });
    }
});

// Deposit Page
app.get('/deposit', isAuthenticated, async (req, res) => {
    try {
        const { data: user } = await supabase
            .from('users')
            .select('id, email, phone, first_name, last_name, balance, is_activated')
            .eq('id', req.session.user.id)
            .single();

        res.render('deposit', { user: user || req.session.user });
    } catch (err) {
        res.render('deposit', { user: req.session.user });
    }
});

// Withdraw Page
app.get('/withdraw', isAuthenticated, async (req, res) => {
    try {
        const { data: user } = await supabase
            .from('users')
            .select('id, email, phone, first_name, last_name, balance')
            .eq('id', req.session.user.id)
            .single();

        res.render('withdraw', { user: user || req.session.user });
    } catch (err) {
        res.render('withdraw', { user: req.session.user });
    }
});

// Logout
app.get('/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            return res.redirect('/dashboard');
        }
        res.redirect('/login');
    });
});

// =====================
// AUTH API
// =====================

// Normalize phone number to 10-digit format (0XXXXXXXXX)
function normalizePhoneNumber(phone) {
    // Remove all non-digits
    let digits = phone.replace(/\D/g, '');

    // Handle international format (+254XXXXXXXXX or 254XXXXXXXXX)
    if (digits.startsWith('254')) {
        digits = '0' + digits.substring(3);
    }

    // If already 10 digits starting with 0, return as is
    if (digits.startsWith('0') && digits.length === 10) {
        return digits;
    }

    // If 9 digits (without leading 0), add the 0
    if (digits.length === 9 && !digits.startsWith('0')) {
        return '0' + digits;
    }

    return digits;
}

// Register
app.post('/register', async (req, res) => {
    try {
        const { email, phone, firstName, lastName, password } = req.body;

        // Validate phone number
        const normalizedPhone = normalizePhoneNumber(phone);
        if (normalizedPhone.length !== 10 || !normalizedPhone.startsWith('0')) {
            return res.render('register', { message: { type: 'error', message: 'Please enter a valid Kenyan phone number' } });
        }

        // Check existing user
        const { data: existing } = await supabase
            .from('users')
            .select('id')
            .eq('email', email.toLowerCase().trim())
            .maybeSingle();

        if (existing) {
            return res.render('register', { message: { type: 'error', message: 'Email already registered' } });
        }

        // Hash password
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);

        // Create user
        const { data: newUser, error } = await supabase
            .from('users')
            .insert({
                email: email.toLowerCase().trim(),
                phone: normalizedPhone,
                first_name: firstName.trim(),
                last_name: lastName?.trim() || null,
                password_hash: passwordHash,
                balance: 0,
                is_activated: false
            })
            .select()
            .single();

        if (error) throw error;

        // Generate JWT
        const accessToken = jwt.sign(
            { id: newUser.id, email: newUser.email },
            process.env.JWT_SECRET || 'jwt-secret',
            { expiresIn: '12h' }
        );

        // Set session
        req.session.user = {
            id: newUser.id,
            email: newUser.email,
            phone: newUser.phone,
            firstName: newUser.first_name,
            lastName: newUser.last_name,
            balance: newUser.balance,
            isActivated: newUser.is_activated,
            accessToken
        };

        // Save session before redirecting
        req.session.save((err) => {
            if (err) console.error('Session save error:', err);
            req.session.message = { type: 'success', message: 'Account created successfully!' };
            res.redirect('/dashboard');
        });
    } catch (err) {
        console.error('Registration error:', err);
        res.render('register', { message: { type: 'error', message: 'Registration failed. Please try again.' } });
    }
});

// Login
app.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        // Find user
        const { data: user, error } = await supabase
            .from('users')
            .select('*')
            .eq('email', email.toLowerCase().trim())
            .single();

        if (!user) {
            return res.render('login', { message: { type: 'error', message: 'Invalid email or password' } });
        }

        // Verify password
        const isValid = await bcrypt.compare(password, user.password_hash);
        if (!isValid) {
            return res.render('login', { message: { type: 'error', message: 'Invalid email or password' } });
        }

        // Generate JWT
        const accessToken = jwt.sign(
            { id: user.id, email: user.email },
            process.env.JWT_SECRET || 'jwt-secret',
            { expiresIn: '12h' }
        );

        // Set session
        req.session.user = {
            id: user.id,
            email: user.email,
            phone: user.phone,
            firstName: user.first_name,
            lastName: user.last_name,
            balance: user.balance,
            isActivated: user.is_activated,
            accessToken
        };

        // Save session before redirecting
        req.session.save((err) => {
            if (err) console.error('Session save error:', err);
            req.session.message = { type: 'success', message: 'Welcome back!' };
            res.redirect('/');
        });
    } catch (err) {
        console.error('Login error:', err);
        res.render('login', { message: { type: 'error', message: 'Login failed. Please try again.' } });
    }
});

// =====================
// PAYMENT API (Rise Payment Integration)
// =====================

// Initiate Payment (M-Pesa STK Push)
app.post('/api/payment/initiate', async (req, res) => {
    try {
        const { phone, amount, email } = req.body;
        const userId = req.session.user.id;

        // Create transaction record
        const { data: transaction, error: txError } = await supabase
            .from('transactions')
            .insert({
                user_id: userId,
                type: 'deposit',
                amount: parseFloat(amount),
                status: 'pending',
                phone: phone,
                metadata: { email }
            })
            .select()
            .single();

        if (txError) throw txError;

        // Call Rise Payment API for M-Pesa
        const response = await axios.post(`${PAYMENT_API_BASE}/api/flow/initiate/mpesa`, {
            amount: amount.toString(),
            currency: 'KES',
            phone: phone,
            email: email,
            fullname: `${req.session.user.firstName} ${req.session.user.lastName || ''}`
        }, {
            headers: { 'Content-Type': 'application/json' }
        });

        if (response.data && response.data.checkoutId) {
            // Update transaction with checkout ID
            await supabase
                .from('transactions')
                .update({
                    checkout_id: response.data.checkoutId,
                    reference: response.data.reference || null,
                    status: 'processing'
                })
                .eq('id', transaction.id);

            res.json({
                success: true,
                checkoutId: response.data.checkoutId,
                transactionId: transaction.id
            });
        } else {
            throw new Error('Invalid response from payment provider');
        }
    } catch (err) {
        console.error('Payment initiation error:', err.response?.data || err.message);
        res.status(500).json({
            success: false,
            message: err.response?.data?.message || 'Failed to initiate payment'
        });
    }
});

// Check Payment Status
app.post('/api/payment/status', async (req, res) => {
    try {
        const { checkoutId } = req.body;

        if (!checkoutId) {
            return res.status(400).json({ status: 'failed', message: 'Invalid checkout ID' });
        }

        // Check with Rise Payment API
        const response = await axios.post(`${PAYMENT_API_BASE}/api/flow/status`, {
            checkoutId: checkoutId
        }, {
            headers: { 'Content-Type': 'application/json' }
        });

        const paymentStatus = response.data?.status || 'pending';

        // Find transaction
        const { data: transaction } = await supabase
            .from('transactions')
            .select('*')
            .eq('checkout_id', checkoutId)
            .single();

        if (transaction && paymentStatus === 'success' && transaction.status !== 'success') {
            // Update transaction status
            await supabase
                .from('transactions')
                .update({ status: 'success', updated_at: new Date().toISOString() })
                .eq('id', transaction.id);

            // Update user balance
            const { data: userData } = await supabase
                .from('users')
                .select('balance')
                .eq('id', transaction.user_id)
                .single();

            const newBalance = (userData?.balance || 0) + transaction.amount;

            await supabase
                .from('users')
                .update({
                    balance: newBalance,
                    is_activated: true,
                    updated_at: new Date().toISOString()
                })
                .eq('id', transaction.user_id);

            // Update session
            if (req.session.user?.id === transaction.user_id) {
                req.session.user.balance = newBalance;
                req.session.user.isActivated = true;
            }
        } else if (transaction && (paymentStatus === 'failed' || paymentStatus === 'cancelled')) {
            await supabase
                .from('transactions')
                .update({ status: 'failed', updated_at: new Date().toISOString() })
                .eq('id', transaction.id);
        }

        res.json({
            status: paymentStatus,
            message: response.data?.message
        });
    } catch (err) {
        console.error('Payment status error:', err.response?.data || err.message);
        res.json({ status: 'pending', message: 'Checking status...' });
    }
});

// =====================
// WITHDRAWAL API
// =====================

app.post('/api/withdraw', async (req, res) => {
    try {
        const { amount, phone } = req.body;
        const userId = req.session.user.id;

        // Check balance
        const { data: user } = await supabase
            .from('users')
            .select('balance')
            .eq('id', userId)
            .single();

        if (!user || user.balance < amount) {
            return res.status(400).json({ success: false, message: 'Insufficient balance' });
        }

        if (amount < 100) {
            return res.status(400).json({ success: false, message: 'Minimum withdrawal is KES 100' });
        }

        // Create withdrawal transaction
        const { data: transaction } = await supabase
            .from('transactions')
            .insert({
                user_id: userId,
                type: 'withdrawal',
                amount: amount,
                status: 'processing',
                phone: phone,
                metadata: { requestedAt: new Date().toISOString() }
            })
            .select()
            .single();

        // Deduct balance immediately
        const newBalance = user.balance - amount;
        await supabase
            .from('users')
            .update({ balance: newBalance, updated_at: new Date().toISOString() })
            .eq('id', userId);

        // Update session
        req.session.user.balance = newBalance;

        // Mark as success (integrate with B2C API for real withdrawals)
        setTimeout(async () => {
            await supabase
                .from('transactions')
                .update({ status: 'success', updated_at: new Date().toISOString() })
                .eq('id', transaction.id);
        }, 2000);

        res.json({
            success: true,
            message: 'Withdrawal initiated',
            newBalance
        });
    } catch (err) {
        console.error('Withdrawal error:', err);
        res.status(500).json({ success: false, message: 'Withdrawal failed' });
    }
});

// =====================
// GAME API
// =====================

// Play Game
app.post('/api/game/play', async (req, res) => {
    try {
        const { betAmount, winAmount, multiplier, segmentIndex } = req.body;
        const userId = req.session.user.id;

        // Get current balance
        const { data: user } = await supabase
            .from('users')
            .select('balance')
            .eq('id', userId)
            .single();

        if (!user || user.balance < betAmount) {
            return res.status(400).json({ success: false, message: 'Insufficient balance' });
        }

        // Calculate new balance
        const newBalance = user.balance - betAmount + winAmount;

        // Update balance
        await supabase
            .from('users')
            .update({
                balance: newBalance,
                updated_at: new Date().toISOString()
            })
            .eq('id', userId);

        // Record game session
        await supabase
            .from('game_sessions')
            .insert({
                user_id: userId,
                bet_amount: betAmount,
                win_amount: winAmount,
                multiplier: multiplier,
                segment_index: segmentIndex
            });

        // If winnings, record transaction
        if (winAmount > betAmount) {
            await supabase
                .from('transactions')
                .insert({
                    user_id: userId,
                    type: 'winnings',
                    amount: winAmount - betAmount,
                    status: 'success',
                    metadata: { multiplier, segmentIndex }
                });
        }

        // Update session
        req.session.user.balance = newBalance;

        res.json({
            success: true,
            balance: newBalance,
            netWin: winAmount - betAmount
        });
    } catch (err) {
        console.error('Game error:', err);
        res.status(500).json({ success: false, message: 'Game error' });
    }
});

// =====================
// USER API
// =====================

app.get('/api/user', async (req, res) => {
    try {
        const { data: user } = await supabase
            .from('users')
            .select('id, email, phone, first_name, last_name, balance, is_activated')
            .eq('id', req.session.user.id)
            .single();

        res.json(user);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch user' });
    }
}); 

// Get Transactions
app.get('/api/transactions', async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 10;

        const { data: transactions } = await supabase
            .from('transactions')
            .select('*')
            .eq('user_id', req.session.user.id)
            .order('created_at', { ascending: false })
            .limit(limit);

        res.json(transactions || []);
    } catch (err) {
        res.status(500).json([]);
    }
});

// 404 handler
app.use((req, res) => {
    res.status(404).render('login', { message: { type: 'error', message: 'Page not found' } });
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Spin Royale running on port ${PORT}`);
});

module.exports = app;
