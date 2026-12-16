-- CreateTable
CREATE TABLE "CorreccionCostoInventario" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "movimientoId" INTEGER NOT NULL,
    "costoAnterior" REAL NOT NULL,
    "costoNuevo" REAL NOT NULL,
    "motivo" TEXT NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "creadoEn" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CorreccionCostoInventario_movimientoId_fkey" FOREIGN KEY ("movimientoId") REFERENCES "MovimientoInventario" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CorreccionCostoInventario_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
