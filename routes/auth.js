const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const router = require('express').Router();
const User = require('../models/User');

const SESSION_DURATION = 12 * 60 * 60; // 12 hours in seconds

// Logout route
router.get('/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            return res.status(500).render('error', { message: 'An error occurred during logout.' });
        }
        const referer = req.get('Referer') || '/login'; // Redirect to the referer or login page
        res.redirect(referer);
    });
});

// Register route
router.post('/register', async (req, res) => {
    try {
        // Check if the user already exists
        const existingUser = await User.findOne({ email: req.body.email });
        if (existingUser) {
            return res.render('register', { message: 'Email is already registered.', type: 'danger' });
        }

        // Hash the password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(req.body.password, salt);

        // Create and save the new user
        const newUser = new User({
            phone: req.body.phone.trim(),
            email: req.body.email.trim(),
            firstName: req.body.firstName.trim(),
            lastName: req.body.lastName.trim(),
            password: hashedPassword,
        });

        const savedUser = await newUser.save();

        // Generate access token
        const accessToken = jwt.sign(
            { id: savedUser._id, isAdmin: savedUser.isAdmin },
            process.env.JWT_SECRET,
            { expiresIn: SESSION_DURATION }
        );

        const { password, ...others } = savedUser._doc;
        const currentUser = { ...others, accessToken };

        // Set session and redirect
        req.session.user = currentUser;
        req.session.message = { type: 'success', message: 'User registered successfully!' };

        return res.redirect('/dashboard');
    } catch (err) {
        res.render('register', { message: 'An error occurred during registration. Please try again.', type: 'danger' });
    }
});

// Login route
router.post('/login', async (req, res) => {
    try {
        const user = await User.findOne({ email: req.body.email.trim() });
        if (!user) {
            return res.render('login', { message: 'User not found!', type: 'danger' });
        }

        // Validate password
        const isPasswordValid = await bcrypt.compare(req.body.password, user.password);
        if (!isPasswordValid) {
            return res.render('login', { message: 'Invalid email or password.', type: 'danger' });
        }

        // Generate access token
        const accessToken = jwt.sign(
            { id: user._id, isAdmin: user.isAdmin },
            process.env.JWT_SECRET,
            { expiresIn: SESSION_DURATION }
        );

        const { password, ...others } = user._doc;
        const currentUser = { ...others, accessToken };

        // Set session and redirect
        req.session.user = currentUser;
        req.session.message = { type: 'success', message: 'Logged in successfully!' };

        return res.redirect('/dashboard');
    } catch (err) {
        res.render('login', { message: 'An error occurred during login. Please try again.', type: 'danger' });
    }
});

module.exports = router;