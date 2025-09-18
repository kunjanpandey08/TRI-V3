// Download invoice as PDF
const puppeteer = require('puppeteer');

const express = require('express');
const Amenity = require('../models/Amenity');
const Booking = require('../models/Booking');
const User = require('../models/User');
const router = express.Router();

function requireUser(req, res, next) {
  if (req.session.role === 'user' || req.session.role === 'superadmin') return next();
  return res.redirect('/');
}

// User dashboard
router.get('/user', requireUser, async (req, res) => {
  const user = await User.findById(req.session.userId);
  res.render('user_dashboard', { username: user.username });
});

// Book amenities page
router.get('/user/book', requireUser, async (req, res) => {
  const amenities = await Amenity.find();
  
  // Calculate general availability (next 30 days) for display
  const today = new Date();
  const oneMonthLater = new Date();
  oneMonthLater.setMonth(today.getMonth() + 1);
  
  const amenitiesWithAvailability = await Promise.all(
    amenities.map(async (amenity) => {
      const generalAvailable = await amenity.getAvailableForDateRange(today, oneMonthLater);
      return {
        ...amenity.toObject(),
        generalAvailable
      };
    })
  );
  
  res.render('book_amenities', { amenities: amenitiesWithAvailability });
});

// API endpoint to check availability for specific date range
router.post('/user/check-availability', requireUser, async (req, res) => {
  try {
    const { startDate, endDate } = req.body;
    if (!startDate || !endDate) {
      return res.json({ error: 'Start date and end date are required' });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    
    if (start > end) {
      return res.json({ error: 'Start date must be before end date' });
    }

    const amenities = await Amenity.find();
    const availability = await Promise.all(
      amenities.map(async (amenity) => {
        const available = await amenity.getAvailableForDateRange(start, end);
        return {
          id: amenity._id,
          name: amenity.name,
          total: amenity.total,
          available
        };
      })
    );

    res.json({ availability });
  } catch (error) {
  // Error checking availability (logging removed for production)
    res.json({ error: 'Failed to check availability' });
  }
});


// Show invoice before confirming booking
router.post('/user/book', requireUser, async (req, res) => {
  const { startDate, endDate } = req.body;
  const amenities = await Amenity.find();
  let selected = [];
  let totalCost = 0;
  const start = new Date(startDate);
  const end = new Date(endDate);
  const days = Math.max(1, Math.ceil((end - start) / (1000*60*60*24)) + 1);
  
  // Check availability for each requested amenity
  for (let a of amenities) {
    const count = parseInt(req.body[`amenity_${a._id}`], 10) || 0;
    if (count > 0) {
      const availableCount = await a.getAvailableForDateRange(start, end);
      if (availableCount < count) {
        req.flash('error', `Not enough availability for ${a.name}. Available: ${availableCount}, Requested: ${count}`);
        return res.redirect('/user/book');
      }
      selected.push({ amenity: a, count, days });
      totalCost += a.price * count * days;
    }
  }
  
  if (selected.length === 0) {
    req.flash('error', 'No amenities selected.');
    return res.redirect('/user/book');
  }
  
  // Render invoice page for confirmation
  res.render('invoice', {
    selected,
    startDate,
    endDate,
    days,
    totalCost: totalCost.toFixed(2)
  });
});

// User profile and booking history
router.get('/user/profile', requireUser, async (req, res) => {
  const user = await User.findById(req.session.userId);
  const bookings = await Booking.find({ user: req.session.userId })
    .populate('amenities.amenity')
    .populate('approvedBy', 'username')
    .populate('cancelledBy', 'username');
  res.render('user_profile', { user, bookings });
});

// Confirm booking after invoice
router.post('/user/confirm-booking', requireUser, async (req, res) => {
  const { startDate, endDate, totalCost } = req.body;
  const amenities = await Amenity.find();
  let selected = [];
  const start = new Date(startDate);
  const end = new Date(endDate);
  
  // Re-check availability before confirming
  for (let a of amenities) {
    const count = parseInt(req.body[`amenity_${a._id}`], 10) || 0;
    if (count > 0) {
      const availableCount = await a.getAvailableForDateRange(start, end);
      if (availableCount < count) {
        req.flash('error', `Availability changed for ${a.name}. Available: ${availableCount}, Requested: ${count}`);
        return res.redirect('/user/book');
      }
      selected.push({ amenity: a._id, count });
    }
  }
  
  if (selected.length === 0) {
    req.flash('error', 'No amenities selected.');
    return res.redirect('/user/book');
  }
  
  const booking = new Booking({
    user: req.session.userId,
    amenities: selected,
    startDate,
    endDate,
    totalCost,
    status: 'pending'
  });
  await booking.save();
  
  // Populate the booking for the confirmation page
  await booking.populate('amenities.amenity');
  req.flash('success', 'Booking submitted successfully! Awaiting admin approval.');
  res.render('booking_confirmation', { booking });
});

// My bookings
router.get('/user/bookings', requireUser, async (req, res) => {
  const bookings = await Booking.find({ user: req.session.userId }).populate('amenities.amenity');
  const user = await User.findById(req.session.userId);
  let cancellationNotification = '';
  if (user && user._bookingCancelledNotification) {
    cancellationNotification = user._bookingCancelledNotification;
    user._bookingCancelledNotification = undefined;
    await user.save();
  }
  res.render('my_bookings', { bookings, cancellationNotification, user });
});

// Superadmin cancel route removed from user.js

router.post('/user/invoice/pdf', async (req, res) => {
  try {
    const invoiceData = JSON.parse(req.body.invoiceData);
    // Render the invoice HTML using EJS (minimal template for PDF)
    const ejs = require('ejs');
    const fs = require('fs');
    const path = require('path');
    const templatePath = path.join(__dirname, '../views/invoice_pdf.ejs');
    const template = fs.readFileSync(templatePath, 'utf8');
    const html = ejs.render(template, {
      selected: invoiceData.selected,
      startDate: invoiceData.startDate,
      endDate: invoiceData.endDate,
      days: invoiceData.days,
      totalCost: invoiceData.totalCost,
      username: invoiceData.username,
      bookingId: invoiceData.bookingId
    });


    // Launch Puppeteer and generate PDF
    let browser, page, pdfBuffer;
    try {
      browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
      page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'networkidle0' });
      pdfBuffer = await page.pdf({ format: 'A4', printBackground: true });
      await browser.close();
    } catch (pdfErr) {
  // PDF generation error (logging removed for production)
      if (browser) await browser.close();
      return res.status(500).send('Failed to generate PDF (Puppeteer error).');
    }

  res.type('pdf');
  res.set('Content-Disposition', 'attachment; filename="invoice.pdf"');
  res.end(pdfBuffer);
  } catch (err) {
    res.status(500).send('Failed to generate PDF.');
  }
});


module.exports = router;
