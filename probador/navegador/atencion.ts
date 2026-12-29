import type { Ctx } from "../../src/lib/base";
import { leidoDe, type Leido } from "./negocio";

export const leerNegocio = async (c: Ctx): Promise<Leido> => leidoDe(c);
