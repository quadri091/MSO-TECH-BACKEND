const Staff = require("../models/staff");
const { HttpError } = require("./errors");

// Staff phone numbers are unique across staff. Customers have no phone number.
// Pass the staff member's own id when updating, so it doesn't clash with itself.
const assertPhoneFree = async (number, { exceptStaffId } = {}) => {
  const staff = await Staff.findOne({ number }).select("_id");
  if (staff && String(staff._id) !== String(exceptStaffId || "")) {
    throw new HttpError(409, "This phone number is already registered");
  }
};

module.exports = { assertPhoneFree };
