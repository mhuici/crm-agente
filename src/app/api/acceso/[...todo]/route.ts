import { acceso } from "@/lib/acceso";

export const GET = (r: Request) => acceso().handler(r);
export const POST = (r: Request) => acceso().handler(r);
