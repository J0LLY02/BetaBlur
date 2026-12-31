// What the tests tell the site they are: a Pixel 10a, or a computer with DEVICE=computer.
const agent = (system, kind) => `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 ${kind}Safari/537.36`;
export const PHONE = { viewport: { width: 411, height: 860 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, userAgent: agent('Linux; Android 10; K', 'Mobile ') };
export const COMPUTER = { viewport: { width: 1280, height: 860 }, userAgent: agent('Windows NT 10.0; Win64; x64', '') };
export const device = process.env.DEVICE === 'computer' ? COMPUTER : PHONE;
