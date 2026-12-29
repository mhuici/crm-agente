export const numero = (n: number) => new Intl.NumberFormat("es-AR").format(n);
export const personas = (n: number) => n === 1 ? "1 contacto" : `${numero(n)} contactos`;
