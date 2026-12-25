// The product name. The iOS build uses its own working name; the website keeps the old one until the
// owner settles on a name for both. `__IOS_BUILD__` comes from `vite build --mode ios`.
export const IOS_BUILD: boolean = typeof __IOS_BUILD__ === 'boolean' && __IOS_BUILD__;
export const APP_NAME = IOS_BUILD ? 'Color Lab' : 'Color Study';
