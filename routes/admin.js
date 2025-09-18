
const express = require('express');
const Amenity = require('../models/Amenity');
const Booking = require('../models/Booking');
const PrivateInventory = require('../models/PrivateInventory');
const User = require('../models/User');

const bcrypt = require('bcrypt');
const router = express.Router();

// Admin booking route removed as requested

// Download monthly bookings report as CSV
const { Parser } = require('json2csv');
router.get('/admin/bookings/report', requireAdminOrSuper, async (req, res) => {
  const { month } = req.query;
  if (!month) return res.status(400).send('Month required');
  const [year, mon] = month.split('-');
  const start = new Date(year, mon - 1, 1);
  const end = new Date(year, mon, 0, 23, 59, 59, 999);
  const bookings = await Booking.find({
    startDate: { $gte: start, $lte: end }
  })
    .populate('user', 'username email phone')
    .populate('amenities.amenity', 'name')
    .populate('approvedBy', 'username')
    .populate('cancelledBy', 'username');
  const data = bookings.map(b => ({
    BookingID: b._id,
    User: b.user ? b.user.username : '',
    Email: b.user ? b.user.email : '',
    Phone: b.user ? b.user.phone : '',
    Amenity: b.amenities.map(a => a.amenity.name).join('; '),
    Quantity: b.amenities.map(a => a.count).join('; '),
    StartDate: b.startDate.toISOString().slice(0,10),
    EndDate: b.endDate.toISOString().slice(0,10),
    Status: b.status,
    ApprovedBy: b.approvedBy ? b.approvedBy.username : '',
    CancelledBy: b.cancelledBy ? b.cancelledBy.username : '',
    RejectionReason: b.rejectionReason || '',
    TotalCost: b.totalCost
  }));
  const parser = new Parser();
  const csv = parser.parse(data);
  res.header('Content-Type', 'text/csv');
  res.attachment(`bookings_${month}.csv`);
  return res.send(csv);
});


// Hardcoded superadmin credentials
const SUPERADMIN = {
  username: 'superadmin',
  email: 'superadmin@tri.com',
  phone: '9999999999',
  password: 'SuperAdmin@123',
  role: 'superadmin'
};

// Ensure superadmin exists in DB
async function ensureSuperAdmin() {
  const existing = await User.findOne({ username: SUPERADMIN.username, role: 'superadmin' });
  if (!existing) {
    const hash = await bcrypt.hash(SUPERADMIN.password, 10);
    await User.create({ ...SUPERADMIN, password: hash });
  // Superadmin created (logging removed for production)
  }
}
ensureSuperAdmin();

function requireSuperAdmin(req, res, next) {
  if (req.session.role === 'superadmin') return next();
  return res.redirect('/');
}
// Allow both admin and superadmin
function requireAdminOrSuper(req, res, next) {
  if (req.session.role === 'admin' || req.session.role === 'superadmin') return next();
  return res.redirect('/');
}


// Replace all requireAdmin with requireAdminOrSuper below

// Admin dashboard
router.get('/admin', requireAdminOrSuper, async (req, res) => {
  const amenities = await Amenity.find();
  res.render('admin_dashboard', { amenities });
});

// View all users and their bookings
router.get('/admin/users', requireAdminOrSuper, async (req, res) => {
  const users = await User.find();
  const bookings = await Booking.find().populate('user').populate('amenities.amenity');
  res.render('admin_users', { users, bookings, session: req.session });
});

// Booking requests
router.get('/admin/requests', requireAdminOrSuper, async (req, res) => {
  const requests = await Booking.find({ status: 'pending' }).populate('user').populate('amenities.amenity');
  res.render('admin_requests', { requests });
});

// Approve booking
router.post('/admin/requests/:id/approve', requireAdminOrSuper, async (req, res) => {
  const booking = await Booking.findById(req.params.id).populate('amenities.amenity');
  if (!booking || booking.status !== 'pending') return res.send('Invalid booking.');
  // Check date-based availability for each amenity
  for (let item of booking.amenities) {
    const amenity = await Amenity.findById(item.amenity._id);
    const availableCount = await amenity.getAvailableForDateRange(booking.startDate, booking.endDate);
    if (availableCount < item.count) {
      req.flash('error', `Not enough availability for ${amenity.name}. Available: ${availableCount}, Requested: ${item.count}`);
      return res.redirect('/admin/requests');
    }
  }
  // All amenities are available, approve the booking
  booking.status = 'approved';
  booking.approvedBy = req.session.userId;
  await booking.save();
  req.flash('success', 'Booking approved successfully!');
  res.redirect('/admin/requests');
});

// Reject booking
router.post('/admin/requests/:id/reject', requireAdminOrSuper, async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking || booking.status !== 'pending') {
    req.flash('error', 'Invalid booking request.');
    return res.redirect('/admin/requests');
  }
  booking.status = 'rejected';
  booking.cancelledBy = req.session.userId;
  booking.rejectionReason = req.body.rejectionReason || '';
  await booking.save();
  req.flash('success', 'Booking rejected successfully.');
  res.redirect('/admin/requests');
});

// Superadmin only: Cancel booking (can cancel any approved booking)
router.post('/admin/requests/:id/cancel', requireSuperAdmin, async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking || booking.status !== 'approved') {
    req.flash('error', 'Invalid booking to cancel.');
    return res.redirect('/admin/users');
  }
  booking.status = 'cancelled';
  booking.cancelledBy = req.session.userId;
  await booking.save();
  // Set a notification for the user
  const user = await User.findById(booking.user);
  if (user) {
    user._bookingCancelledNotification = `Your booking from ${booking.startDate.toDateString()} to ${booking.endDate.toDateString()} has been cancelled by superadmin.`;
    await user.save();
  }
  req.flash('success', 'Booking cancelled by superadmin.');
  res.redirect('/admin/users');
});


// Manage amenities
router.get('/admin/amenities', requireAdminOrSuper, async (req, res) => {
  const amenities = await Amenity.find();
  
  // Calculate current availability for each amenity (for today onwards for display purposes)
  const today = new Date();
  const oneMonthLater = new Date();
  oneMonthLater.setMonth(today.getMonth() + 1);
  
  const amenitiesWithAvailability = await Promise.all(
    amenities.map(async (amenity) => {
      const currentAvailable = await amenity.getAvailableForDateRange(today, oneMonthLater);
      return {
        ...amenity.toObject(),
        currentAvailable
      };
    })
  );
  
  res.render('admin_amenities', { amenities: amenitiesWithAvailability });
});

// Add amenity
router.post('/admin/amenities/add', requireAdminOrSuper, async (req, res) => {
  const { name, total, unit, price } = req.body;
  const amenity = new Amenity({
    name,
    total,
    unit,
    price
  });
  await amenity.save();
  req.flash('success', 'Amenity added successfully!');
  res.redirect('/admin/amenities');
});

// Remove amenity
router.post('/admin/amenities/:id/delete', requireAdminOrSuper, async (req, res) => {
  await Amenity.findByIdAndDelete(req.params.id);
  res.redirect('/admin/amenities');
});


// Private inventory
router.get('/admin/private-inventory', requireAdminOrSuper, async (req, res) => {
  const items = await PrivateInventory.find();
  res.render('admin_private_inventory', { items });
});

// Add private inventory item
router.post('/admin/private-inventory/add', requireAdminOrSuper, async (req, res) => {
  const { name, quantity, description } = req.body;
  const item = new PrivateInventory({ name, quantity, description });
  await item.save();
  res.redirect('/admin/private-inventory');
});

// Update private inventory item
router.post('/admin/private-inventory/:id/update', requireAdminOrSuper, async (req, res) => {
  const { name, quantity, description } = req.body;
  await PrivateInventory.findByIdAndUpdate(req.params.id, { name, quantity, description, lastUpdated: new Date() });
  res.redirect('/admin/private-inventory');
});

// Delete private inventory item
router.post('/admin/private-inventory/:id/delete', requireAdminOrSuper, async (req, res) => {
  await PrivateInventory.findByIdAndDelete(req.params.id);
  res.redirect('/admin/private-inventory');
});

module.exports = router;
