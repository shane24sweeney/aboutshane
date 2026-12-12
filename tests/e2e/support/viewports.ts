/**
 * The widest screen that gets the phone layout (bottom nav bar); matches the phone breakpoint in
 * frontend/src/components/Navigation.css. Read by mobile.spec.ts and by
 * playwright.config.ts, which leaves the phone-layout checks out of wider devices altogether.
 */
export const PHONE_MAX_WIDTH = 600;
