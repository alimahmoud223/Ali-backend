const allowTo = (...roles) => {
  return (req, res, next) => {
    const userRoles = req.user?.roles || [];

    if (!userRoles.some((role) => roles.includes(role))) {
      return res.status(403).json({ message: req.t("auth.forbidden") });
    }

    next();
  };
};

export { allowTo };
