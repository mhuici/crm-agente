// En el navegador no hay servidor, ni base, ni criptografía de Node: lo que las nombra no se usa en la página de prueba.
const no = (): never => { throw new Error("Eso no existe en la página de prueba"); };
export { no as createHash, no as randomBytes, no as randomUUID, no as conNegocio, no as suelta, no as pool };
export const conSistema = no;
export const esUuid = (s: unknown): s is string => typeof s === "string" && s.length > 0;
export default class SinServidor { static APIError = class extends Error {}; static Beta = { Messages: class {} }; }
