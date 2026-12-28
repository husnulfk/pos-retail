import assert from 'node:assert/strict'
import test from 'node:test'

import {
  listTransactions,
  returnTransaction,
  voidTransaction,
} from './transactionApi.ts'

test('listTransactions builds filter query params and sends bearer token', async () => {
  const originalFetch = globalThis.fetch
  let capturedUrl = ''
  let capturedAuth = ''

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input)
    capturedAuth = new Headers(init?.headers).get('Authorization') ?? ''
    return new Response(JSON.stringify({ data: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const rows = await listTransactions('tok-abc', {
      from: '2026-12-01',
      to: '2026-12-29',
      shift_id: 5,
      status: 'COMPLETED',
      search: ' INV-001 ',
    })
    assert.equal(capturedAuth, 'Bearer tok-abc')
    assert.equal(
      capturedUrl,
      '/api/v1/transactions?from=2026-12-01&to=2026-12-29&shift_id=5&status=COMPLETED&search=INV-001',
    )
    assert.deepEqual(rows, [])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('voidTransaction and returnTransaction send trimmed payloads and surface errors', async () => {
  const originalFetch = globalThis.fetch
  const calls: { url: string; body: unknown }[] = []

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) })
    return new Response(
      JSON.stringify({
        data: {
          id: 99,
          return_id: 1,
          transaction_id: 99,
          receipt_no: 'INV-99',
          refund_amount: 4000,
          status: 'VOIDED',
          approved_by: 2,
          reason: 'Salah scan',
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }) as typeof fetch

  try {
    await voidTransaction('tok', 99, {
      reason: '  Salah scan  ',
      supervisor_username: ' spv01 ',
      supervisor_pin: ' 222222 ',
    })
    await returnTransaction('tok', 99, {
      items: [{ product_id: 101, qty: 1 }],
      reason: '  Rusak  ',
    })

    assert.deepEqual(calls[0], {
      url: '/api/v1/transactions/99/void',
      body: {
        reason: 'Salah scan',
        supervisor_username: 'spv01',
        supervisor_pin: '222222',
      },
    })
    assert.deepEqual(calls[1], {
      url: '/api/v1/transactions/99/return',
      body: {
        items: [{ product_id: 101, qty: 1 }],
        reason: 'Rusak',
        supervisor_username: '',
        supervisor_pin: '',
      },
    })

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ error: { message: 'PIN supervisor salah' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch

    await assert.rejects(
      () => voidTransaction('tok', 99, { reason: 'Tes' }),
      /PIN supervisor salah/,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
