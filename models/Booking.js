const mongoose = require('mongoose');

const bookingSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  amenities: [
    {
      amenity: { type: mongoose.Schema.Types.ObjectId, ref: 'Amenity' },
      count: Number
    }
  ],
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending' },
  totalCost: { type: Number, required: true },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
  rejectionReason: { type: String },
  recipientName: { type: String }
});

module.exports = mongoose.model('Booking', bookingSchema);
