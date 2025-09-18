const express = require('express');
const bcrypt = require('bcrypt');
const User = require('../models/User');
const router = express.Router();

// Signup page
router.get('/signup', (req, res) => {
  res.render('signup');
});

// Signup handler
router.post('/signup', async (req, res) => {
  const { username, email, phone, password } = req.body;
  const role = 'user';
  try {
    const hash = await bcrypt.hash(password, 10);
    const user = new User({ username, email, phone, password: hash, role });
    await user.save();
    res.redirect('/');
  } catch (err) {
    res.send('Signup failed. Username, email, or phone may already exist.');
  }
});

// Login handler
router.post('/login', async (req, res) => {
  const { identifier, password } = req.body;
  // identifier can be username, email, or phone
  const user = await User.findOne({
    $or: [
      { username: identifier },
      { email: identifier },
      { phone: identifier }
    ]
  });
  if (!user) return res.send('Invalid credentials.');
  const match = await bcrypt.compare(password, user.password);
  if (!match) return res.send('Invalid credentials.');
  req.session.userId = user._id;
  req.session.role = user.role;
  // Redirect admins and superadmins to admin dashboard
  if (user.role === 'admin' || user.role === 'superadmin') return res.redirect('/admin');
  return res.redirect('/user');
});

// Logout
router.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/');
  });
});

module.exports = router;
