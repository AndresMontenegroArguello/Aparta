# Revisión de la entrega

Repositorio: https://github.com/AndresMontenegroArguello/Aparta

Aparta permite a organizadores de encuentros pequeños reducir las reservas vacías. Cada asistente deja un depósito de 1 USDC de Testnet. Soroban custodia el dinero y decide su destino según el horario, la cancelación y la llegada registrada por el organizador.

| Requisito | Evidencia |
|---|---|
| Custodiar y pagar según reglas | `reserve`, `check_in` y `claim_no_show` en [src/lib.rs](../src/lib.rs) |
| Devolver o entregar según una condición | `cancel` devuelve antes del inicio; `check_in` devuelve al asistir; la inasistencia paga al organizador después del cierre |
| Intento sin permiso que falla | `attacker_cannot_withdraw_another_attendees_usdc_deposit` en [src/test.rs](../src/test.rs); verifica que los saldos y la reserva no cambien |
| Contrato en Testnet | [Manifiesto, hash del código y recibos](../deployments/testnet-usdc.json) |
| Reserva y reembolso con USDC | [Reserva](https://stellar.expert/explorer/testnet/tx/3851f7acf73aace927722e9231656df568c7812cecab402b3963d6df2a403fd0), [reembolso](https://stellar.expert/explorer/testnet/tx/da9010138835935d0032898be00c818e55a9cdcf45e99b7112ec186659a2a03c) |
| Llegada y reembolso del organizador | [Ensayo completo](../deployments/testnet-usdc-rehearsal.json) |
| Transparencia | `/e/sesion-usdc/transparency/`: saldo real, movimientos, comprobantes en Stellar Expert y exportación CSV de las filas cargadas |
| Frontend en el repositorio | Plantillas y código fuente en `reservations/`; ambos bundles compilados se incluyen en `static/reservations/dist/` |
| Mínimo 25 commits | `python3 scripts/check_submission.py` cuenta commits con cambios reales y verifica los archivos y saldos documentados |

La transparencia no publica los nombres ni los identificadores privados de inscripción. Su historial está limitado al período retenido por Stellar RPC, aproximadamente siete días; muestra el rango cargado y permite consultar los recibos en el explorador. La llegada física la confirma el organizador: el contrato no puede observarla por sí solo.

Para comprobar el contrato sin firmar ni mover fondos:

```sh
node scripts/inspect-testnet.mjs CCRJJY5YPLWBFLGH5GE5T2I54IHQPT3BFWVVZAJDKWEE6PACMHICPRUJ GBGFFGHSU56QI3E3GDBT54N5E7ZH6FPUOML7QCNTUIZUDYIMVOGRCMQV --wasm target/wasm32v1-none/release/aparta.wasm --deployment deployments/testnet-usdc.json
```

La compilación local requiere Stellar CLI y el target Rust `wasm32v1-none`. Los tests de Django y del cliente no requieren cuentas, claves ni conexión a Testnet. Los workflows de GitHub verifican frontend, migraciones, aplicación y contrato en cada push.
