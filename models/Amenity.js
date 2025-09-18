const mongoose = require('mongoose');

const amenitySchema = new mongoose.Schema({
  name: { type: String, required: true },
  total: { type: Number, required: true },
  unit: { type: String, required: true }, // e.g. rooms, beds, seats
  price: { type: Number, required: true }
});

// Virtual field to calculate available count based on approved bookings for a date range
amenitySchema.methods.getAvailableForDateRange = async function(startDate, endDate) {
  const Booking = require('./Booking');
  
  // Find all approved bookings that overlap with the requested date range
  const overlappingBookings = await Booking.find({
    status: 'approved',
    $or: [
      // Booking starts during our range
      { startDate: { $gte: startDate, $lte: endDate } },
      // Booking ends during our range  
      { endDate: { $gte: startDate, $lte: endDate } },
      // Booking spans our entire range
      { startDate: { $lte: startDate }, endDate: { $gte: endDate } }
    ]
  }).populate('amenities.amenity');

  // Calculate total count booked for this amenity during the date range
  let totalBooked = 0;
  overlappingBookings.forEach(booking => {
    booking.amenities.forEach(item => {
      if (item.amenity._id.toString() === this._id.toString()) {
        totalBooked += item.count;
      }
    });
  });

  return Math.max(0, this.total - totalBooked);
};

module.exports = mongoose.model('Amenity', amenitySchema);
