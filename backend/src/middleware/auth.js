const jwt = require('jsonwebtoken');
const { HttpError } = require('../lib/util');

function signToken(ctx, user) {
  return jwt.sign({ sub: user.id, role: user.role }, ctx.jwtSecret, {
    expiresIn: ctx.jwtExpiresIn,
  });
}

function readUser(ctx, req) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  try {
    return jwt.verify(token, ctx.jwtSecret);
  } catch {
    return undefined; // a token was sent but is invalid or expired
  }
}

/** Loads req.user from the token; the user must exist in the database. */
function makeAuth(ctx) {
  async function load(req, optional) {
    const payload = readUser(ctx, req);
    if (payload === null && optional) return;
    if (!payload) throw new HttpError(401, 'UNAUTHORIZED', 'Please log in');
    const user = await ctx.db('users')
      .select('id', 'name', 'phone', 'role', 'doctor_id', 'travel_minutes')
      .where({ id: payload.sub })
      .first();
    if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Please log in');
    if (user.role === 'doctor') {
      const doc = await ctx.db('doctors').select('id', 'status').where({ user_id: user.id }).first();
      user.doctor_id = doc ? doc.id : null;
      user.doctor_status = doc ? doc.status : null;
    }
    req.user = user;
  }

  const requireAuth = (...roles) => async (req, _res, next) => {
    await load(req, false);
    if (roles.length && !roles.includes(req.user.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'You are not allowed to do this');
    }
    next();
  };

  const optionalAuth = async (req, _res, next) => {
    await load(req, true);
    next();
  };

  return { requireAuth, optionalAuth };
}

/** Admin manages every doctor; staff and doctors only their own. */
function canManageDoctor(user, doctorId) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return (user.role === 'staff' || user.role === 'doctor') && user.doctor_id === doctorId;
}

function assertCanManageDoctor(user, doctorId) {
  if (!canManageDoctor(user, doctorId)) {
    throw new HttpError(403, 'FORBIDDEN', 'You do not manage this doctor');
  }
}

module.exports = { signToken, makeAuth, canManageDoctor, assertCanManageDoctor };
