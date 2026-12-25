const axios = require("axios");
const { HttpError } = require("./errors");

// Mapbox Geocoding for address search and reverse lookup. Results keep the shape
// the app already reads: { id, text, place_name, center: [lng, lat] }.
const mapboxToken = () => {
  const token = process.env.MAPBOX_TOKEN;
  if (!token) throw new HttpError(500, "Map service is not configured");
  return token;
};

const mapFail = () => new HttpError(502, "The map service could not answer. Try again.");

const GEOCODE = "https://api.mapbox.com/search/geocode/v6";

// The name shown first: the place's name if it has one, otherwise the street line.
const labelOf = (props) => props.name || props.full_address || props.place_formatted || "";

const searchPlaces = async (q, proximity) => {
  const token = mapboxToken();
  const params = {
    q,
    country: "ng",
    language: "en",
    limit: 6,
    access_token: token,
  };
  if (proximity) params.proximity = `${proximity.lng},${proximity.lat}`;

  let data;
  try {
    ({ data } = await axios.get(`${GEOCODE}/forward`, { params, timeout: 10000 }));
  } catch (error) {
    console.warn("Mapbox search failed:", error.message);
    throw mapFail();
  }

  return (data.features || [])
    .filter((f) => f.geometry?.coordinates)
    .map((f) => {
      const p = f.properties || {};
      return {
        id: p.mapbox_id || "",
        text: labelOf(p),
        place_name: p.full_address || p.place_formatted || labelOf(p),
        center: f.geometry.coordinates,
      };
    });
};

const reversePlace = async (lng, lat) => {
  const token = mapboxToken();
  let data;
  try {
    ({ data } = await axios.get(`${GEOCODE}/reverse`, {
      params: { longitude: lng, latitude: lat, language: "en", limit: 1, access_token: token },
      timeout: 10000,
    }));
  } catch (error) {
    console.warn("Mapbox reverse lookup failed:", error.message);
    throw mapFail();
  }
  if (data.message && /token/i.test(data.message)) {
    throw new HttpError(502, "The map token was refused. Check MAPBOX_TOKEN.");
  }
  const first = data.features?.[0];
  if (!first) return [];
  const p = first.properties || {};
  return [
    {
      text: labelOf(p),
      place_name: p.full_address || p.place_formatted || labelOf(p),
      center: [lng, lat],
    },
  ];
};

module.exports = { searchPlaces, reversePlace };
