# Spec 03D: Tarjetas de Crédito — Eliminación Total de `needs_review` y `last_closed_total`

> **Estado:** Lista para implementación  
> **Specs que reemplaza / extiende:** Reemplaza las secciones de `needs_review` / `NEEDS_REVIEW` de [`spec-03-tarjetas-credito/01-core-tarjetas-y-consumos.md`](./spec-03-tarjetas-credito/01-core-tarjetas-y-consumos.md), [`02-cierre-extractos-catchup-y-cuotas-avanzadas.md`](./spec-03-tarjetas-credito/02-cierre-extractos-catchup-y-cuotas-avanzadas.md) y [`spec-03b-tarjetas-credito-evolucion/00-spec-padre.md`](./spec-03b-tarjetas-credito-evolucion/00-spec-padre.md); cierra el ítem diferido explícitamente en [`spec-03c-tarjetas-credito-planificacion-y-ajustes.md`](./spec-03c-tarjetas-credito-planificacion-y-ajustes.md).  
> **Base objetivo:** `develop` (post-Spec 027 — estructura de subcarpetas `use-cases/`, `helpers/`, `mappers/`, `models/`, `calculators/`, ESLint 10, TypeScript 6, Jest 30 — y post-merge de Spec 03C).  
> **¿Requiere migración de BD?** **Sí** — migración TypeORM reversible que elimina las columnas `needs_review` y `last_closed_total` de `credit_card_statements`.

---

## 1. Origen, Diagnóstico y Propósito

ContaWave calcula los totales y el arrastre de cada extracto de tarjeta **en vivo desde el Libro Diario** (`computeCreditCardStatementChain` nunca congela balances históricos). Sin embargo, en la Spec 03 original se añadió un mecanismo de bandera persistida (`credit_card_statements.needs_review` + `last_closed_total`) para alertar cuando se editaba o borraba un movimiento perteneciente a un extracto ya cerrado.

En la práctica, este mecanismo introdujo complejidad accidental desproporcionada frente a su valor real:

1. **Acoplamiento transversal innecesario entre `ledger` y `credit-cards`:**
   - Obligó a mantener un puerto entero (`CreditCardReviewPort`), un adaptador SQL raw (`TypeOrmCreditCardReviewAdapter`) y lógica de disparo en `CreateTransactionUseCase`, `UpdateTransactionUseCase` y `DeleteTransactionUseCase` para inspeccionar tablas de tarjetas en cada mutación del Libro Diario.
2. **Mantenimiento manual repetido en 11 casos de uso de `credit-cards`:**
   - Cada caso de uso de cuotas, pagos, reintegros, cierres y overrides tenía que acordarse de encender/propagar `needsReview = true` y mantener `lastClosedTotal` (incluyendo consultas adicionales `getCardDetail` dentro de transacciones `SERIALIZABLE` en `CloseOrAdjustStatementUseCase` y `UndoInstallmentPlanTerminationUseCase`).
3. **Fricción UX y estado pegajoso:**
   - Si el usuario corregía un error pasado, el estado `NEEDS_REVIEW` lo redirigía al extracto viejo con un banner amarillo (`Requiere revisión`) y lo obligaba a reabrir y reconfirmar el cierre aunque el movimiento ya hubiera vuelto a su valor original.
4. **`last_closed_total` sin uso propio:**
   - Auditoría del codebase confirma que `last_closed_total` **no se muestra en ninguna pantalla ni interviene en ningún cálculo financiero**; su único consumidor era la lógica de disparo/limpieza de `needs_review`.

**Objetivo de esta spec:** eliminar por completo `NEEDS_REVIEW`, `needs_review`, `last_closed_total`, el puerto `CreditCardReviewPort` y toda la UI asociada, dejando un modelo simple y transparente donde el Libro Diario es la única fuente de verdad y cualquier cambio histórico recalcula en silencio.

---

## 2. Invariantes Contables, de Dominio y de Arquitectura (Innegociables)

1. **El Libro Diario es la única fuente de verdad (recálculo silencioso total):**
   - Editar, crear, eliminar o diferir cualquier movimiento que caiga en un período cerrado recalcula automáticamente ese extracto, el arrastre posterior y la deuda total **sin** flags, banners, toasts ni confirmaciones adicionales.
   - Si el usuario había registrado un ajuste manual de saldo en un extracto cerrado y posteriormente carga un gasto histórico olvidado, el Libro Diario suma ambos movimientos igual que en cualquier cuenta de efectivo o banco; el usuario notará la diferencia en su saldo actual y podrá retirar el ajuste anterior o volver a ajustar el saldo sin burocracia adicional.
2. **Desacople total `ledger` → `credit-cards` para mutaciones manuales:**
   - El bounded context `ledger` no mantiene ningún puerto, adaptador ni helper para consultar `credit_cards`, `credit_card_statements` o `credit_card_transaction_cycle_overrides` al crear, editar o eliminar asientos manuales. _(Solo permanece intacto el chequeo de ownership de sub-ledgers en `TypeOrmLedgerRepository` para proteger asientos propios de `CREDIT_CARD` / `LOAN` / `COMMITMENT`.)_
3. **El cierre de extractos (`closedAt`) permanece 100% intacto:**
   - Los estados `OPEN`, `INACTIVE`, `PENDING_CLOSE`, `CLOSED` y `CLOSED_BY_CATCHUP` continúan operando igual.
   - El flujo de **Cerrar extracto** y **Ajustar extracto** (`StatementCloseWorkspace`) sigue permitiendo fijar fechas reales de cierre/vencimiento, registrar cargos bancarios, intereses de cuotas y ajuste de saldo contra el banco en cualquier momento.
   - Se preservan todas las reglas dependientes de `closedAt !== null`:
     - Bloqueo de editar cuotas ya facturadas en extractos cerrados (`UpdateInstallmentPlanUseCase` e `InstallmentPlanDetailWorkspace`).
     - Restricción de que la nueva fecha de cierre no sea anterior al último extracto cerrado (`UpdateCreditCardUseCase`) **y el override automático al ciclo abierto** cuando se realiza un ajuste general de saldo sin fecha explícita el mismo día de un cierre anticipado (`todayIso <= latestClosedClosingDate`), para que el ajuste caiga en el ciclo abierto y no altere el extracto recién cerrado.
     - Regla de `canDelete` (no borrar tarjetas con extractos cerrados reales) y eliminación automática del extracto inicial de onboarding cuando queda vacío tras reclasificar el 100% del saldo inicial (`CreateInstallmentPlanUseCase` → `deleteStatement(openingSt.id)`).
     - En `CloseOrAdjustStatementUseCase`, al guardar un cierre o reajuste se mantiene `statement.closedAt = new Date()` para que un extracto de onboarding reajustado manualmente deje de considerarse `isUntouchedOnboardingStatement`.
4. **Selección determinista de `activeStatement`:**
   - Al abrir una tarjeta sin `period` explícito, `activeStatement` elige el último ciclo en estado `PENDING_CLOSE`; si no hay ninguno pendiente de cierre, elige `currentOpenCycle`. Nunca salta a un extracto ya cerrado.
5. **Cero código muerto y cero deuda de esquema:**
   - Ambas columnas (`needs_review` y `last_closed_total`) se eliminan con migración TypeORM reversible (`up` y `down`).
   - Todo método de repositorio, helper, campo de DTO o fixture que quede sin consumidores tras la poda debe eliminarse para pasar `npm run check:dead-code` (`knip`) con `0` hallazgos.

---

## 3. Esquema de Base de Datos y Migración TypeORM

### 3.1 Nueva Migración Reversible

Crear archivo en `backend/src/shared/infrastructure/database/migrations/` con timestamp secuencial posterior a `1787000000000-AllowSingleInstallmentInCreditCardPlans.ts` (por ejemplo, `1787100000000-DropCreditCardStatementNeedsReviewAndLastClosedTotal.ts`):

- **`up(queryRunner)`:**
  ```sql
  ALTER TABLE "credit_card_statements"
    DROP COLUMN IF EXISTS "needs_review",
    DROP COLUMN IF EXISTS "last_closed_total";
  ```
- **`down(queryRunner)`:**
  ```sql
  ALTER TABLE "credit_card_statements"
    ADD COLUMN IF NOT EXISTS "needs_review" boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS "last_closed_total" numeric(18,4);
  ```

> **Regla de despliegue (`AGENTS.md §4`):** aplicar localmente con `npm run migration:run --workspace=backend` sin ejecutar `db:reset` ni `db:drop` salvo solicitud explícita del usuario. No se requieren cambios en seeders (`default.scenario.ts` / `base.scenario.ts`), ya que no siembran filas de `credit_card_statements` con estas columnas.

---

## 4. Cambios en `@sistema-contable/shared`

Archivo: `shared/src/credit-cards.ts`

1. **`CreditCardStatementDerivedStatusSchema`:**
   - Remover `'NEEDS_REVIEW'`. Valores finales:
     ```typescript
     export const CreditCardStatementDerivedStatusSchema = z.enum([
       'OPEN',
       'INACTIVE',
       'PENDING_CLOSE',
       'CLOSED',
       'CLOSED_BY_CATCHUP',
     ]);
     ```
2. **DTOs y tipos de snapshot:**
   - `CreditCardCycleSummaryDto`: eliminar `needsReview: boolean` y `lastClosedTotal: number | null`.
   - `CreditCardListItemDto`: eliminar `needsReviewCount: number`.
   - `PersistedStatementSnapshot`: eliminar `needsReview: boolean` y `lastClosedTotal: number | null`.
3. **Motor puro (`deriveStatementStatus` y `computeCreditCardStatementChain`):**
   - En `deriveStatementStatus`: eliminar el parámetro `needsReview` y la rama `if (needsReview) return 'NEEDS_REVIEW';`. Cuando `closedAt !== null`, retornar directamente `closedByCatchup ? 'CLOSED_BY_CATCHUP' : 'CLOSED'`.
   - En `computeCreditCardStatementChain`: dejar de pasar `needsReview` a `deriveStatementStatus` y dejar de emitir `needsReview` y `lastClosedTotal` en cada ciclo resultante.

---

## 5. Cambios en Backend (Rutas Post-Spec 027 en `develop`)

### 5.1 Bounded Context `ledger` — Desacople Total

1. **Eliminar archivos completos:**
   - `backend/src/ledger/application/ports/credit-card-review.port.ts`
   - `backend/src/ledger/application/helpers/credit-card-review-trigger.helper.ts`
   - `backend/src/ledger/infrastructure/persistence/adapters/typeorm-credit-card-review.adapter.ts`
2. **`backend/src/ledger/infrastructure/ledger.module.ts`:**
   - Eliminar importaciones, provider y export de `CreditCardReviewPort` y `TypeOrmCreditCardReviewAdapter`.
3. **`backend/src/ledger/domain/repositories/ledger.repository.ts` y `backend/src/ledger/infrastructure/persistence/repositories/typeorm-ledger.repository.ts`:**
   - **Limpieza anti-dead-code (`knip`):** eliminar `findAccountsByIds(accountIds: string[], userId: string)` del puerto abstracto y su implementación TypeORM (sus únicos llamadores eran `UpdateTransactionUseCase` y `DeleteTransactionUseCase` para alimentar `CreditCardReviewPort`).
4. **`backend/src/ledger/application/helpers/transaction-entry.helper.ts`:**
   - Eliminar `collectCreditCardTouches`, el import de `CreditCardStatementTouch` y el tipo `BuiltTransactionEntries`.
   - Simplificar `buildValidatedJournalEntries` para retornar directamente `Promise<JournalEntry[]>` (eliminando `accountsById`, cuyo único consumidor era `collectCreditCardTouches`, y el import de `Account` si queda sin uso).
5. **Casos de uso del Libro Diario:**
   - `backend/src/ledger/application/use-cases/create-transaction.use-case.ts`: quitar `creditCardReviewPort` del constructor, recibir `journalEntries` directamente desde `buildValidatedJournalEntries` (sin `loadedAccountsById`), y quitar `collectCreditCardTouches` y la llamada a `markClosedCreditCardStatementsForReview`.
   - `backend/src/ledger/application/use-cases/update-transaction.use-case.ts`: quitar `creditCardReviewPort` del constructor, eliminar la carga previa de cuentas (`oldAccountIds`, `oldAccountsList`, `oldAccountsById`, `hasOldCreditCard`, `findAccountsByIds` y el import de `Account`), quitar `getCycleOverridePeriod`, `collectCreditCardTouches` y `markClosedCreditCardStatementsForReview`.
   - `backend/src/ledger/application/use-cases/delete-transaction.use-case.ts`: quitar `creditCardReviewPort` del constructor, eliminar `accountIds`, `accountsList`, `findAccountsByIds`, `hasCreditCard`, `getCycleOverridePeriod` y `markClosedCreditCardStatementsForReview`.

### 5.2 Bounded Context `credit-cards` — Persistencia, Dominio y Casos de Uso

1. **Entidad, modelo, mappers y repositorio:**
   - `backend/src/credit-cards/infrastructure/persistence/entities/credit-card-statement.entity.ts`: eliminar columnas `@Column` `needsReview` y `lastClosedTotal`.
   - `backend/src/credit-cards/domain/models/credit-card.model.ts`: eliminar `needsReview` y `lastClosedTotal` de `CreditCardStatement` (y de tipos de entrada de guardado si aplica).
   - `backend/src/credit-cards/infrastructure/persistence/mappers/credit-card.mapper.ts`: eliminar mapeo de `needsReview` y `lastClosedTotal`.
   - `backend/src/credit-cards/application/mappers/credit-card.mapper.ts`: eliminar `needsReviewCount: state.needsReviewCount`.
   - `backend/src/credit-cards/domain/repositories/credit-card.repository.ts` y `backend/src/credit-cards/infrastructure/persistence/repositories/typeorm-credit-card.repository.ts`:
     - Quitar `needsReview` y `lastClosedTotal` de `SaveCreditCardStatementInput` / `saveStatement`.
     - **Limpieza anti-dead-code (`knip`):** eliminar los métodos `findStatementsByPeriods`, `findStatementsByCard` y `saveStatements` del puerto abstracto y su implementación TypeORM (verificar con grep que quedan con `0` llamadores tras limpiar los casos de uso abajo).
2. **Calculador de dominio (`backend/src/credit-cards/domain/calculators/credit-card-statement-calculator.ts`):**
   - Eliminar `needsReviewCount` de `ComputedCreditCardState` y de su retorno.
   - Eliminar `needsReview` y `lastClosedTotal` de `buildPersistedSnapshots`.
   - En `hasStatementMetadata`: eliminar `return Boolean(statement.needsReview);` y retornar `false` al final de las guardas (así `isUntouchedOnboardingStatement` sigue evaluando el resto de metadatos del extracto sin referenciar `needsReview`).
   - En `computeCreditCardState`: reemplazar `pendingOrReview` por `pendingCloseCycles`:
     ```typescript
     const pendingCloseCycles = cycles.filter((c) => c.derivedStatus === 'PENDING_CLOSE');
     const openCycles = cycles.filter((c) => c.derivedStatus === 'OPEN');
     const currentOpenCycle = openCycles[0] || cycles[cycles.length - 1];
     const activeStatement =
       pendingCloseCycles.length > 0
         ? pendingCloseCycles[pendingCloseCycles.length - 1]
         : currentOpenCycle;
     ```
3. **Helper de ventanas (`backend/src/credit-cards/application/helpers/credit-card-statement-window.helper.ts`):**
   - Eliminar `markClosedStatementForReviewOnDate` (y el import de `CreditCardRepository` que queda sin uso).
   - Quitar `needsReview` y `lastClosedTotal` de `buildCardPersistedSnapshots`.
   - Conservar `buildCardPersistedSnapshots` y `resolvePeriodForCardDate` (siguen siendo usados por `DecayInstallmentPlanUseCase` y `RefundInstallmentPlanUseCase`).
4. **Limpieza en los 11 casos de uso de `credit-cards/application/use-cases/`:**
   - **`close-or-adjust-statement.use-case.ts`:**
     - Quitar `needsReview` y `lastClosedTotal` al crear/actualizar extractos y al hacer catch-up de períodos anteriores.
     - Simplificar `upsertStatementHeader` para retornar directamente `Promise<CreditCardStatement>` (eliminar `wasClosedBefore` y `previousClosedTotal`).
     - Simplificar `processCatchupPendingStatements` para retornar `Promise<void>` (eliminar `catchupStatementEntities`).
     - Eliminar `finalizeAndPropagateReview` (o reducirlo a marcar `statement.closedAt = new Date()`, `statement.closedByCatchup = false` y persistir con `saveStatement(statement)`), eliminando la consulta extra `getCardDetail` dentro de la transacción `SERIALIZABLE` y todo el bloque `laterClosed` / `toFlag`.
   - **`create-credit-card.use-case.ts`:**
     - Quitar `needsReview: false` y `lastClosedTotal` de las creaciones de `CreditCardStatement`.
   - **`create-installment-plan.use-case.ts`:**
     - Quitar `needsReview` y `lastClosedTotal` al construir `PersistedStatementSnapshot`.
     - En `replacePartialOpeningTransaction`: eliminar los parámetros huérfanos (`openingSt`, `isOpeningStUntouched`, `reclassifiedInOpeningPeriod`, `existingInOpeningPeriod`, `decimals`) y el bloque `if (openingSt && openingSt.closedAt !== null)` que solo escribía `lastClosedTotal` / `needsReview` y llamaba a `saveStatement`.
     - En `clearExhaustedOpeningTransaction`: eliminar todas las escrituras a `openingSt.lastClosedTotal`, `openingSt.needsReview = true` y `saveStatement(openingSt)` (cuando `!isOpeningStUntouched` o cuando existen cuotas en `openingPeriod`, hacer `return` directamente; cuando `hasOtherTx === true`, no guardar nada). **Conservar intacta** la eliminación del extracto inicial de onboarding no tocado (`await this.creditCardRepository.deleteStatement(openingSt.id)`) cuando `isOpeningStUntouched === true`, no quedan cuotas en `openingPeriod` (`reclassifiedInOpeningPeriod` y `existingInOpeningPeriod` en `0`) y `!hasOtherTx`.
     - Eliminar el método privado `flagAffectedClosedStatements(cardId, targetPeriods)` y su invocación en `execute`.
   - **`decay-installment-plan.use-case.ts`:**
     - Eliminar `flagClosedAffectedStatements` y su invocación (y limpiar imports que queden sin uso como `comparePeriods` si no se usa en otra línea).
   - **`delete-installment-plan.use-case.ts`:**
     - Eliminar `flagAffectedClosedStatements` y su invocación.
     - Simplificar `collectPlanReferences` para devolver solo `txIdsToDelete` (eliminar `affectedPeriods`).
   - **`record-credit-card-payment.use-case.ts`:**
     - Eliminar import y llamada a `markClosedStatementForReviewOnDate` (y `todayIso` / `resolveTodayIso` si quedan sin uso).
   - **`record-credit-card-refund.use-case.ts`:**
     - Eliminar import y llamada a `markClosedStatementForReviewOnDate` (y `todayIso` / `resolveTodayIso` si quedan sin uso).
   - **`refund-installment-plan.use-case.ts`:**
     - Eliminar el bloque final `closedAffected` que seteaba `st.needsReview = true` y llamaba a `saveStatements`.
   - **`set-transaction-cycle-override.use-case.ts`:**
     - Quitar `needsReview` y `lastClosedTotal` al armar `PersistedStatementSnapshot`.
     - Eliminar el bloque final que buscaba `closedToReview` para marcar `st.needsReview = true` y llamaba a `saveStatements` (conservar intactas todas las validaciones de período natural, override válido e inserción/borrado del override).
   - **`undo-installment-plan-termination.use-case.ts`:**
     - Eliminar por completo `reconcileClosedStatementsAfterUndo`, `findStatementsNeedingUpdate` y las variables locales que solo alimentaban esa reconciliación (`wasDecayed`, `hadBilledRefundCredit` si ya no se usan), eliminando además la llamada redundante a `getCardDetail` dentro de la transacción `SERIALIZABLE`.
   - **`update-credit-card.use-case.ts`:**
     - Quitar `needsReview: false` y `lastClosedTotal: null` al crear/actualizar `CreditCardStatement`.

---

## 6. Cambios en Frontend

1. **`frontend/src/components/credit-cards/credit-card-ui.ts`:**
   - En `getStatementStatusBadgeMeta`: eliminar `case 'NEEDS_REVIEW':`.
   - En `getStatementPrimaryCtaLabel`: eliminar `if (status === 'NEEDS_REVIEW') return 'Revisar extracto';`.
2. **`frontend/src/app/credit-cards/[id]/page.tsx`:**
   - Eliminar el banner condicional `{selectedCycle.derivedStatus === 'NEEDS_REVIEW' && (...)}`.
   - Actualizar comentario `{/* Banners for multi-pending */}`.
3. **`frontend/src/components/credit-cards/StatementCloseWorkspace.tsx`:**
   - En `getStatementPageTitle`: eliminar `if (derivedStatus === 'NEEDS_REVIEW') return 'Revisar extracto';` (un extracto cerrado muestra siempre `'Ajustar extracto'`).
   - En `getPrimaryStatementCtaLabel`: eliminar `if (params.derivedStatus === 'NEEDS_REVIEW') return 'Confirmar revisión';` (un extracto cerrado muestra siempre `'Guardar cambios'`).
   - Eliminar el bloque `{/* Review Banner */}` (`{selectedCycle.derivedStatus === 'NEEDS_REVIEW' && (...)}`).
   - _(Revisar firma de `getStatementPageTitle` y `getPrimaryStatementCtaLabel`: si `derivedStatus` deja de usarse en ambos helpers, remover ese parámetro para cumplir ESLint `no-unused-vars`.)_
4. **`frontend/src/components/credit-cards/RefundInstallmentModal.tsx`:**
   - Quitar `needsReview: c.needsReview` y `lastClosedTotal: c.lastClosedTotal` del mapeo a `persistedStatements`.

---

## 7. Plan de Pruebas Obligatorio (Espejo 1:1 + Coverage Thresholds)

### 7.1 Tests a Eliminar

- `backend/test/ledger/application/helpers/credit-card-review-trigger.helper.spec.ts` (el helper desaparece).

### 7.2 Tests Existentes a Actualizar

1. **`shared/test/credit-cards.spec.ts`:**
   - Eliminar aserciones y fixtures de `NEEDS_REVIEW`, `needsReview` y `lastClosedTotal`.
   - Verificar que `deriveStatementStatus` retorna `'CLOSED'` (o `'CLOSED_BY_CATCHUP'`) cuando `closedAt !== null`.
2. **`backend/test/ledger/` (unitarios e integración):**
   - `application/helpers/transaction-entry.helper.spec.ts`: eliminar tests de `collectCreditCardTouches` y adaptar la expectativa de `buildValidatedJournalEntries` a su retorno `JournalEntry[]`.
   - `application/helpers/transaction-guards.helper.spec.ts`: eliminar el import de `CreditCardReviewPort` y `buildReviewPortMock` (y su paso al constructor de los casos de uso).
   - `application/use-cases/create-transaction.use-case.spec.ts`, `update-transaction.use-case.spec.ts`, `delete-transaction.use-case.spec.ts`: quitar el mock de `CreditCardReviewPort` del constructor, cualquier expectativa de disparo de revisión y los mocks de `findAccountsByIds` que quedan obsoletos.
   - `integration/delete-transaction.spec.ts`, `ledger-validation.spec.ts`, `multi-item-validation.spec.ts`, `periods-locking.spec.ts`, `update-transaction.spec.ts`: quitar el binding/mock de `CreditCardReviewPort` del setup de módulo y cualquier mock obsoleto de `findAccountsByIds`.
3. **`backend/test/credit-cards/`:**
   - `helpers/credit-card-harness.ts`: quitar `needsReview`, `lastClosedTotal`, los métodos eliminados (`findStatementsByPeriods`, `findStatementsByCard`, `saveStatements`) del repositorio in-memory de tarjetas, el import/mock de `CreditCardReviewPort` (`reviewPort`) y `findAccountsByIds` del repositorio in-memory de ledger si existe.
   - `application/helpers/credit-card-statement-window.helper.spec.ts`: eliminar tests de `markClosedStatementForReviewOnDate`; conservar cobertura 100% de `buildCardPersistedSnapshots` y `resolvePeriodForCardDate`.
   - `application/helpers/credit-card-payment-plan-builder.helper.spec.ts`, `application/mappers/credit-card.mapper.spec.ts`, `infrastructure/persistence/mappers/credit-card.mapper.spec.ts`, `domain/models/credit-card.model.spec.ts`, `domain/calculators/credit-card-calculator.spec.ts`, `domain/calculators/credit-card-statement-calculator.spec.ts`: limpiar fixtures y aserciones de `needsReview`, `needsReviewCount` y `lastClosedTotal`.
   - `application/use-cases/close-or-adjust-statement.use-case.spec.ts`, `create-credit-card.use-case.spec.ts`, `create-installment-plan.use-case.spec.ts`, `set-transaction-cycle-override.use-case.spec.ts`, `update-credit-card.use-case.spec.ts` (y tests de `decay`, `delete`, `refund`, `undo`, `record-payment`, `record-refund` si los referencian): reemplazar aserciones que esperaban `needsReview === true` / `NEEDS_REVIEW` por aserciones que verifiquen que el extracto cerrado permanece en `'CLOSED'` con su `totalStatement` recalculado automáticamente. En `update-credit-card.use-case.spec.ts` (cierre anticipado el mismo día), reemplazar `needsReview === false` verificando que el `totalStatement` del extracto cerrado `2027-01` no cambió y que el ajuste cayó en `2027-02`.
4. **`frontend/src/tests/`:**
   - `CreditCardModalsAndUiCoverage.test.tsx`: quitar casos `'NEEDS_REVIEW'` y campos `needsReview`/`lastClosedTotal`/`needsReviewCount` de fixtures.
   - `CreditCardWorkspacesCoverage.test.tsx`: reemplazar el test de banner `NEEDS_REVIEW` para cubrir `CLOSED` (`Ajustar extracto` / `Guardar cambios`) y el resto de interacciones (search, defer/revert override, inline edit, A1 interest edit) sin perder cobertura.
   - `CreditCardsUI.test.tsx`, `PagesBranchCoverage.test.tsx`, `QuickTransactionForm.test.tsx`, `RecordCardPaymentAndPasswordModals.test.tsx`: limpiar `needsReview`, `lastClosedTotal` y `needsReviewCount` de fixtures.

### 7.3 Nuevos Tests de Regresión Recomendados

1. **`backend/test/credit-cards/domain/calculators/credit-card-statement-calculator.spec.ts`:**
   - Con un extracto pasado `CLOSED` cuyo total cambió por un movimiento posterior y sin ciclos `PENDING_CLOSE`, `activeStatement` apunta al ciclo `OPEN` actual (no al extracto cerrado pasado).
2. **`backend/test/credit-cards/application/use-cases/close-or-adjust-statement.use-case.spec.ts`:**
   - Reajustar un extracto cerrado anterior recalcula los extractos cerrados posteriores y el saldo actual sin cambiar su estado `CLOSED`.
3. **`backend/test/credit-cards/application/use-cases/create-installment-plan.use-case.spec.ts`:**
   - Reclasificar el 100% del saldo inicial en cuotas futuras sigue eliminando el extracto inicial de onboarding no tocado (`deleteStatement`).

---

## 8. Quality Gates de Cierre

Antes de dar la tarea por terminada en el worktree de implementación, ejecutar obligatoriamente:

```bash
npm run shared:build
npm run migration:run --workspace=backend
npm run validate
npm run format:check
bash .agents/skills/ux-copy-humanizer/scripts/audit-ui-smells.sh frontend/src/app/credit-cards frontend/src/components/credit-cards
```

Verificar además que:

- `git grep -i -E "needs_?review|needsReview|NEEDS_REVIEW|CreditCardReviewPort|lastClosedTotal|last_closed_total" -- shared/src backend/src frontend/src` devuelva únicamente la migración histórica inicial (`1786600000000-AddCreditCardsCoreTables.ts`) y la nueva migración de eliminación (`1787100000000-DropCreditCardStatementNeedsReviewAndLastClosedTotal.ts`).
- `git grep -n "findAccountsByIds" -- backend/src/ledger` devuelva `0` resultados.
