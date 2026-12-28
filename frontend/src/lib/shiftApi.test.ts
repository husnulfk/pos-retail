import assert from 'node:assert/strict'
import test from 'node:test'

import {
  getCurrentShiftCashMovements,
  recordShiftCashMovement,
} from './shiftApi.ts'

test('getCurrentShiftCashMovements sends bearer token and returns summary', async () => {
  const originalFetch = globalThis.fetch
  let capturedUrl = ''
  let capturedAuth = ''

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input)
    capturedAuth = new Headers(init?.headers).get('Authorization') ?? ''
    return new Response(
      JSON.stringify({
        data: {
          shift_id: 7,
          total_cash_in: 50000,
          total_cash_out: 15000,
          net_cash: 35000,
          movements: [],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }) as typeof fetch

  try {
    const res = await getCurrentShiftCashMovements('tok-123')
    assert.equal(capturedUrl, '/api/v1/shifts/current/cash-movements')
    assert.equal(capturedAuth, 'Bearer tok-123')
    assert.equal(res.net_cash, 35000)
    assert.deepEqual(res.movements, [])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('recordShiftCashMovement trims reason and surfaces API errors', async () => {
  const originalFetch = globalThis.fetch
  let capturedMethod = ''
  let capturedBody = ''

  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    capturedMethod = init?.method ?? ''
    capturedBody = String(init?.body ?? '')
    return new Response(
      JSON.stringify({
        data: {
          id: 1,
          shift_id: 7,
          user_id: 3,
          movement_type: 'CASH_OUT',
          amount: 12000,
          reason: 'Beli kantong',
          created_at: '2026-12-29T00:00:00Z',
        },
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } },
    )
  }) as typeof fetch

  try {
    const mov = await recordShiftCashMovement('tok-123', {
      movement_type: 'CASH_OUT',
      amount: 12000,
      reason: '  Beli kantong  ',
    })
    assert.equal(capturedMethod, 'POST')
    assert.deepEqual(JSON.parse(capturedBody), {
      movement_type: 'CASH_OUT',
      amount: 12000,
      reason: 'Beli kantong',
    })
    assert.equal(mov.id, 1)

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ error: { message: 'shift kasir belum dibuka' } }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch

    await assert.rejects(
      () =>
        recordShiftCashMovement('tok-123', {
          movement_type: 'CASH_IN',
          amount: 5000,
          reason: 'Tes',
        }),
      /shift kasir belum dibuka/,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
