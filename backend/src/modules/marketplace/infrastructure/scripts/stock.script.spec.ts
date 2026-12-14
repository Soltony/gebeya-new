import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { OutOfStockError, StockCountError, stockScript } from './stock.script.js';

// An in-memory stand-in for the Prisma calls the stock script makes. Selects
// are ignored: rows carry every field the script reads.
type Row = Record<string, any>;
const db = {
  levels: [] as Row[],
  lines: [] as Row[],
  allocations: [] as Row[],
  movements: [] as Row[],
};

const matches = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([key, cond]) => {
    if (key === 'location') return row.location.status === cond.status;
    if (key === 'orderItem')
      return db.lines.find((l) => l.id === row.orderItemId)?.orderId === cond.orderId;
    if (cond && typeof cond === 'object' && 'in' in cond) return cond.in.includes(row[key]);
    return row[key] === cond;
  });

const copy = (row: Row | undefined) => (row ? { ...row } : null);

const fakePrisma: Row = {
  combinationInventoryLevel: {
    findUnique: async ({ where }: Row) =>
      copy(
        where.id
          ? db.levels.find((l) => l.id === where.id)
          : db.levels.find((l) => matches(l, where.itemId_locationId_combinationKey)),
      ),
    findMany: async ({ where }: Row) => db.levels.filter((l) => matches(l, where)).map(copy),
    updateMany: async ({ where, data }: Row) => {
      const rows = db.levels.filter((l) => matches(l, where));
      for (const row of rows) Object.assign(row, data);
      return { count: rows.length };
    },
    create: async ({ data }: Row) => {
      const row = { id: `lvl${db.levels.length + 1}`, reservedQuantity: 0, ...data };
      db.levels.push(row);
      return row;
    },
  },
  orderItem: {
    // By order (the line ids), then by id and stockTracked, as reserveOrderStock reads them.
    findMany: async ({ where }: Row) =>
      db.lines
        .filter((l) => matches(l, where))
        .map((l) => ({
          ...l,
          stockAllocations: db.allocations.filter(
            (a) => a.orderItemId === l.id && ['RESERVED', 'COMMITTED'].includes(a.status),
          ),
        })),
  },
  orderItemStockAllocation: {
    create: async ({ data }: Row) => {
      db.allocations.push({ id: `al${db.allocations.length + 1}`, status: 'RESERVED', ...data });
    },
    findMany: async ({ where }: Row) =>
      db.allocations
        .filter((a) => matches(a, where))
        .map((a) => ({
          ...a,
          orderItem: { itemId: db.lines.find((l) => l.id === a.orderItemId)!.itemId },
        })),
    updateMany: async ({ where, data }: Row) => {
      const rows = db.allocations.filter((a) => matches(a, where));
      for (const row of rows) Object.assign(row, data);
      return { count: rows.length };
    },
  },
  stockMovement: {
    create: async ({ data }: Row) => {
      db.movements.push(data);
    },
  },
};

const { reserveOrderStock, releaseOrderStock, commitOrderStock, syncOrderStock, setOnHand } =
  stockScript(fakeScriptDeps({ prisma: fakePrisma as never, sendSms: vi.fn() as never }));
const tx = fakePrisma as never;

const sizes = [
  {
    id: 'size',
    name: 'Size',
    values: [
      { id: 's36', label: '36' },
      { id: 's37', label: '37' },
    ],
  },
];

function level(id: string, locationId: string, onHand: number, reserved = 0) {
  return {
    id,
    itemId: 'shoe',
    locationId,
    combinationKey: 's36',
    quantityOnHand: onHand,
    reservedQuantity: reserved,
    location: { id: locationId, name: `${locationId} shop`, status: 'ACTIVE' },
  };
}

function line(quantity: number, threshold: number | null = null) {
  return {
    id: 'line1',
    orderId: 'order1',
    itemId: 'shoe',
    quantity,
    stockTracked: true,
    item: { name: 'Shoe', merchantId: 'm1', lowStockThreshold: threshold, optionGroups: sizes },
    optionSelections: [{ optionValueId: 's36' }],
  };
}

const quantities = () =>
  db.levels.map((l) => [l.id, l.quantityOnHand, l.reservedQuantity] as const);

beforeEach(() => {
  db.levels = [];
  db.lines = [];
  db.allocations = [];
  db.movements = [];
});

describe('reserveOrderStock', () => {
  test('reserves from the location with most available and records it', async () => {
    db.levels = [level('a', 'bole', 2), level('b', 'piassa', 5)];
    db.lines = [line(3)];

    await reserveOrderStock(tx, 'order1');

    expect(quantities()).toEqual([
      ['a', 2, 0],
      ['b', 5, 3],
    ]);
    expect(db.allocations).toMatchObject([
      { orderItemId: 'line1', stockLevelId: 'b', quantity: 3, status: 'RESERVED' },
    ]);
    expect(db.movements).toMatchObject([
      { type: 'RESERVE', reservedChange: 3, onHandAfter: 5, reservedAfter: 3, orderId: 'order1' },
    ]);
  });

  test('finds the order’s lines through their ids, never by filtering OrderItem on stockTracked', async () => {
    // Filtering on orderId and stockTracked lets SQL Server scan OrderItem,
    // which deadlocks with another order placed at the same moment.
    db.levels = [level('b', 'piassa', 5)];
    db.lines = [line(1), { ...line(1), id: 'other', orderId: 'order2' }];
    const findMany = vi.spyOn(fakePrisma.orderItem, 'findMany');

    await reserveOrderStock(tx, 'order1');

    const calls = findMany.mock.calls as Array<[Row]>;
    expect(calls.map(([args]) => args.where)).toEqual([
      { orderId: 'order1' },
      { id: { in: ['line1'] }, stockTracked: true },
    ]);
    expect(calls[0]![0].select).toEqual({ id: true });
    expect(db.allocations).toMatchObject([{ orderItemId: 'line1', quantity: 1 }]);
    findMany.mockRestore();
  });

  test('reads nothing more for an order with no lines', async () => {
    const findMany = vi.spyOn(fakePrisma.orderItem, 'findMany');

    await expect(reserveOrderStock(tx, 'empty')).resolves.toEqual([]);

    expect(findMany).toHaveBeenCalledTimes(1);
    findMany.mockRestore();
  });

  test('splits a line no single location can supply', async () => {
    db.levels = [level('a', 'bole', 2), level('b', 'piassa', 3, 1)];
    db.lines = [line(4)];

    await reserveOrderStock(tx, 'order1');

    expect(db.allocations.map((a) => [a.stockLevelId, a.quantity])).toEqual([
      ['a', 2],
      ['b', 2],
    ]);
  });

  test('refuses what is not there, without touching stock', async () => {
    db.levels = [level('a', 'bole', 2, 1)];
    db.lines = [line(2)];

    await expect(reserveOrderStock(tx, 'order1')).rejects.toThrow(
      new OutOfStockError('Only 1 of Shoe (Size: 36) left in stock.'),
    );
    expect(quantities()).toEqual([['a', 2, 1]]);
  });

  test('inactive locations do not sell', async () => {
    db.levels = [
      { ...level('a', 'bole', 5), location: { id: 'bole', name: 'x', status: 'INACTIVE' } },
    ];
    db.lines = [line(1)];

    await expect(reserveOrderStock(tx, 'order1')).rejects.toBeInstanceOf(OutOfStockError);
  });

  test('reports a combination that just fell to the low-stock threshold', async () => {
    db.levels = [level('a', 'bole', 5)];
    db.lines = [line(3, 2)];

    const hits = await reserveOrderStock(tx, 'order1');

    expect(hits).toEqual([
      {
        merchantId: 'm1',
        itemName: 'Shoe',
        label: 'Size: 36',
        locationName: 'bole shop',
        available: 2,
      },
    ]);
  });

  test('a line that already holds stock is left alone', async () => {
    db.levels = [level('a', 'bole', 5)];
    db.lines = [line(1)];
    await reserveOrderStock(tx, 'order1');
    await reserveOrderStock(tx, 'order1');

    expect(quantities()).toEqual([['a', 5, 1]]);
  });
});

describe('releasing and committing', () => {
  beforeEach(async () => {
    db.levels = [level('a', 'bole', 5)];
    db.lines = [line(2)];
    await reserveOrderStock(tx, 'order1');
    db.movements = [];
  });

  test('cancelling gives the units back', async () => {
    await releaseOrderStock(tx, 'order1');

    expect(quantities()).toEqual([['a', 5, 0]]);
    expect(db.allocations[0]!.status).toBe('RELEASED');
    expect(db.movements).toMatchObject([{ type: 'RELEASE', reservedChange: -2 }]);
  });

  test('delivering takes them off the shelf, once', async () => {
    await commitOrderStock(tx, 'order1');
    await commitOrderStock(tx, 'order1');
    await releaseOrderStock(tx, 'order1');

    expect(quantities()).toEqual([['a', 3, 0]]);
    expect(db.allocations[0]!.status).toBe('COMMITTED');
    expect(db.movements).toMatchObject([{ type: 'COMMIT', onHandChange: -2, reservedChange: -2 }]);
  });

  test('reopening a cancelled order reserves again', async () => {
    await syncOrderStock(tx, 'order1', 'CANCELLED');
    await syncOrderStock(tx, 'order1', 'ON_DELIVERY');

    expect(quantities()).toEqual([['a', 5, 2]]);
    expect(db.allocations.map((a) => a.status)).toEqual(['RELEASED', 'RESERVED']);
  });
});

describe('setOnHand', () => {
  const target = {
    itemId: 'shoe',
    locationId: 'bole',
    locationName: 'bole shop',
    combinationKey: 's36',
    optionValueIds: ['s36'],
    label: 'Size: 36',
  };
  const meta = { reason: 'Stock count', actorId: 'u1' };

  test('records the difference as an adjustment', async () => {
    db.levels = [level('a', 'bole', 5, 1)];

    expect(await setOnHand(tx, { ...target, quantityOnHand: 8 }, meta)).toBe(true);
    expect(quantities()).toEqual([['a', 8, 1]]);
    expect(db.movements).toMatchObject([
      { type: 'ADJUST', onHandChange: 3, onHandAfter: 8, reason: 'Stock count', actorId: 'u1' },
    ]);
  });

  test('cannot go below what open orders hold', async () => {
    db.levels = [level('a', 'bole', 5, 3)];

    await expect(setOnHand(tx, { ...target, quantityOnHand: 2 }, meta)).rejects.toThrow(
      new StockCountError(
        'Size: 36 at bole shop: 3 are reserved for open orders, so on hand cannot be less.',
      ),
    );
  });

  test('a first count creates the row; an unchanged one records nothing', async () => {
    expect(await setOnHand(tx, { ...target, quantityOnHand: 0 }, meta)).toBe(false);
    expect(await setOnHand(tx, { ...target, quantityOnHand: 4 }, meta)).toBe(true);
    expect(await setOnHand(tx, { ...target, quantityOnHand: 4 }, meta)).toBe(false);
    expect(db.levels).toMatchObject([{ quantityOnHand: 4, combinationKey: 's36' }]);
    expect(db.movements).toHaveLength(1);
  });
});
