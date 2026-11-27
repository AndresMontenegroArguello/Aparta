# Aparta

**Apartá tu cupo con un depósito. Llegás al evento y lo recuperás.**

En un concierto acústico de doce personas, una silla reservada que queda vacía le cuesta el lugar a alguien más. Aparta permite que cada asistente deje un depósito al reservar. El contrato lo custodia y lo devuelve cuando el organizador registra su llegada. Cada asistente puede comprobar las reglas antes de comprometer fondos.

## Probalo en un minuto

Desde la raíz del repositorio, con Rust y Cargo instalados, ejecutá la demo. La primera compilación descarga y compila las dependencias. La demo corre en el entorno local de Soroban con un activo de prueba de Stellar.

```sh
cargo test --locked demo_un_cupo -- --nocapture
```

Hay **un cupo** y el depósito es de **10 unidades**. La prueba verifica los saldos en cada paso.

| Paso | Resultado |
|---|---|
| Ana reserva | Su saldo baja de 10 a 0. El contrato custodia 10. |
| Luis intenta reservar | El contrato devuelve el error `Full`. |
| Ana cancela a tiempo | Recupera sus 10 y libera el cupo. |
| Luis reserva y el organizador confirma su llegada | Luis recupera sus 10. El saldo del contrato queda en 0. |

## Reglas del evento

Cada despliegue fija el organizador, el contrato del activo de Stellar, el depósito en unidades mínimas, el aforo, la hora de inicio y el cierre del registro de llegadas. Los horarios son segundos Unix y se comparan con la hora del ledger. Cada dirección puede mantener una reserva activa.

| Operación | Quién autoriza | Cuándo y qué ocurre |
|---|---|---|
| `reserve(attendee)` | Asistente | Antes del inicio, si queda cupo. Transfiere el depósito al contrato. |
| `cancel(attendee)` | Asistente | Antes del inicio, recupera el depósito y libera la reserva. Si el evento fue cancelado, puede recuperarlo incluso después del cierre. |
| `check_in(attendee)` | Organizador | Desde el inicio inclusive hasta el cierre exclusive. Devuelve el depósito al asistente y marca su llegada. |
| `claim_no_show(attendee)` | Organizador | A partir del cierre inclusive. Una reserva pendiente de un evento vigente entrega su depósito al organizador. |
| `cancel_event()` | Organizador | Antes del inicio. Cierra las reservas y habilita el reembolso individual. |
| `event()`, `booking(attendee)` | Consulta pública | Muestran las condiciones del evento y el estado de una dirección. |

El organizador confirma quién llegó físicamente. Si omite registrar una llegada antes del cierre, esa reserva sigue pendiente y su depósito se puede cobrar como inasistencia. El reembolso por cancelación del evento lo solicita cada asistente con `cancel`.

## Cómo funciona en Rust y Soroban

El contrato guarda las condiciones compartidas en el almacenamiento de la instancia y cada reserva en una entrada persistente asociada a una dirección. `Booking` es un enum con tres estados: `Reserved`, `Attended` y `Forfeited`. Una cancelación elimina la entrada para permitir una nueva reserva. El contador `pending` indica cuántas reservas tienen dinero pendiente de liquidación.

`require_auth()` exige la autorización del actor correspondiente. En `reserve`, el asistente también autoriza el movimiento del activo hacia Aparta. La función interna `settle` solo liquida una reserva abierta y transfiere desde el contrato al destinatario establecido por las reglas. Si el activo rechaza la transferencia, la transacción revierte los cambios y el depósito sigue pendiente.

## Verificación

Herramientas usadas: Rust 1.100.0, Soroban SDK 28.0.0 y Stellar CLI 30.0.1. Cargo.lock fija la resolución de dependencias. Para ejecutar toda la suite en Rust:

```sh
cargo test --locked
```

Para compilar y ejecutar las mismas pruebas contra el Wasm de entrega en macOS o Linux (con Rust instalado mediante rustup y Stellar CLI en el PATH):

```sh
rustup target add wasm32v1-none
stellar contract build --locked
APARTA_WASM="$PWD/target/wasm32v1-none/release/aparta.wasm" cargo test --locked
```

Las pruebas usan el contrato de activos de Stellar del entorno de pruebas. Cubren el último cupo, reservas duplicadas, cancelación y nueva reserva, permisos, fronteras horarias, reembolsos independientes, inasistencias y fallos de transferencia. Un segundo intento de cobrar una reserva liquidada falla. La demo se ejecuta sin cuenta, claves ni fondos de red.

[Contrato](src/lib.rs) · [Pruebas y demo](src/test.rs)
