const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const userService = require('../services/user.service');

const getMe = catchAsync(async (req, res) => {
  const user = await userService.getProfile(req.user.id);
  return success(res, { user });
});

const updateMe = catchAsync(async (req, res) => {
  const user = await userService.updateProfile(req.user.id, req.body);
  return success(res, { user });
});

const changePassword = catchAsync(async (req, res) => {
  await userService.changePassword(req.user.id, req.body);
  return success(res, { message: 'Password updated successfully.' });
});

const setActiveOrganization = catchAsync(async (req, res) => {
  const user = await userService.setActiveOrganization(req.user.id, req.body.organizationId);
  return success(res, { user });
});

module.exports = { getMe, updateMe, changePassword, setActiveOrganization };
