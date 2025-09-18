const mongoose = require('mongoose');

const privateInventorySchema = new mongoose.Schema({
  name: { type: String, required: true },
  quantity: { type: Number, required: true },
  description: { type: String },
  lastUpdated: { type: Date, default: Date.now }
});

module.exports = mongoose.model('PrivateInventory', privateInventorySchema);
