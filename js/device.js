// Is this a phone, or a computer with room for heavier work? Works in workers too.
const { userAgentData: hints, userAgent = '' } = globalThis.navigator || {};
export const isPhone = hints?.mobile || /Android|iPhone|iPad|Mobile/.test(userAgent);
export const device = isPhone ? 'phone' : 'computer';
