// Entry point for TRI Sikkim Facility Management App
const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const path = require('path');

const flash = require('connect-flash');
const app = express();

require('dotenv').config();

// MongoDB connection
mongoose.connect('mongodb://localhost:27017/tri_sikkim', {
  useNewUrlParser: true,
  useUnifiedTopology: true
}).then(() => console.log('MongoDB connected'))
  .catch(err => console.log(err));

// Middleware

app.use(express.urlencoded({ extended: true }));
app.use(express.json()); // Add JSON parsing middleware for API endpoints
app.use(express.static(path.join(__dirname, 'public')));
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));


app.use(session({
  secret: 'tri_secret',
  resave: false,
  saveUninitialized: false
}));

app.use(flash());
app.use((req, res, next) => {
  res.locals.success = req.flash('success');
  res.locals.error = req.flash('error');
  next();
});

// Routes
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/user');
const adminRoutes = require('./routes/admin');
app.use('/', authRoutes);
app.use('/', userRoutes);
app.use('/', adminRoutes);

app.get('/', (req, res) => {
  res.render('login');
});

const PORT = 8000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
