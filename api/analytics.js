'use strict';

const handlers = require('./_lib/handlers');

module.exports = function (req, res) {
  return handlers.analytics(req, res);
};
