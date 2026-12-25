const Location = require("../models/location");
const maps = require("../utils/maps");
const { presentLocation } = require("../utils/serialize");
const { HttpError } = require("../utils/errors");
const { MAX_LOCATIONS_PER_USER } = require("../config/constants");
const { isObjectId, isCoords, str } = require("../utils/validate");

// Makes one saved address the default and clears the flag on the rest.
const makeDefault = async (userId, id) => {
  await Location.updateMany({ userId, _id: { $ne: id } }, { $set: { isDefault: false } });
  await Location.updateOne({ _id: id }, { $set: { isDefault: true } });
};

const list = async (req, res) => {
  const data = await Location.find({ userId: req.user._id }).sort({ isDefault: -1, lastUsedAt: -1, createdAt: -1 });
  res.json({ message: "Locations fetched", data: data.map(presentLocation) });
};

// Save an address from the map. Saving the same address again just returns it.
const create = async (req, res) => {
  const address = str(req.body.address, 300);
  const lng = Number(req.body.lng);
  const lat = Number(req.body.lat);
  if (!address) throw new HttpError(400, "Address is required");
  if (!isCoords(lng, lat)) throw new HttpError(400, "Pick a valid point on the map");

  const wantDefault = req.body.isDefault === true;
  const existing = await Location.findOne({ userId: req.user._id, address });
  if (existing) {
    if (wantDefault && !existing.isDefault) {
      await makeDefault(req.user._id, existing._id);
      existing.isDefault = true;
    }
    return res.json({ message: "Location already saved", data: presentLocation(existing) });
  }

  if ((await Location.countDocuments({ userId: req.user._id })) >= MAX_LOCATIONS_PER_USER) {
    throw new HttpError(400, `You can save up to ${MAX_LOCATIONS_PER_USER} locations. Delete one first.`);
  }
  const isFirst = !(await Location.exists({ userId: req.user._id }));
  const location = await Location.create({
    userId: req.user._id,
    address,
    label: str(req.body.label, 40),
    coordinates: [lng, lat],
    recipientName: str(req.body.recipientName, 80),
    isDefault: isFirst || wantDefault,
  });
  if (wantDefault && !isFirst) await makeDefault(req.user._id, location._id);
  res.status(201).json({ message: "Location saved", data: presentLocation(location) });
};

const update = async (req, res) => {
  const { id } = req.params;
  if (!isObjectId(id)) throw new HttpError(400, "Invalid location id");
  const loc = await Location.findOne({ _id: id, userId: req.user._id });
  if (!loc) throw new HttpError(404, "Location not found");

  if (req.body.label !== undefined) loc.label = str(req.body.label, 40);
  if (req.body.recipientName !== undefined) loc.recipientName = str(req.body.recipientName, 80);
  await loc.save();
  // A default must always exist, so it can only be moved to another address, never switched off.
  if (req.body.isDefault === true && !loc.isDefault) {
    await makeDefault(req.user._id, loc._id);
    loc.isDefault = true;
  }
  res.json({ message: "Location updated", data: presentLocation(loc) });
};

const remove = async (req, res) => {
  const { id } = req.params;
  if (!isObjectId(id)) throw new HttpError(400, "Invalid location id");
  const removed = await Location.findOneAndDelete({ _id: id, userId: req.user._id });
  if (!removed) throw new HttpError(404, "Location not found");
  if (removed.isDefault) {
    const next = await Location.findOne({ userId: req.user._id }).sort({ lastUsedAt: -1, createdAt: -1 });
    if (next) await Location.updateOne({ _id: next._id }, { $set: { isDefault: true } });
  }
  res.json({ message: "Location deleted" });
};

// Place search for the map. The Mapbox token never leaves the server.
const search = async (req, res) => {
  const q = str(req.query.q, 100);
  if (q.length < 3) throw new HttpError(400, "Type at least 3 letters");
  const lng = Number(req.query.lng);
  const lat = Number(req.query.lat);
  const data = await maps.searchPlaces(q, isCoords(lng, lat) ? { lng, lat } : null);
  res.json({ message: "Places found", data });
};

// The name of the place under a map pin.
const reverse = async (req, res) => {
  const lng = Number(req.query.lng);
  const lat = Number(req.query.lat);
  if (!isCoords(lng, lat)) throw new HttpError(400, "Pick a valid point on the map");
  res.json({ message: "Place found", data: await maps.reversePlace(lng, lat) });
};

module.exports = { list, create, update, remove, search, reverse };
