// Fingerprint sign-in with the browser's own WebAuthn: Windows Hello, Touch ID, Android. The fingerprint is checked by
// the device and never sent; the server only gets a signature. Browsers allow it on https:// addresses and on localhost.

const toBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const toText = (buf) => btoa(Array.from(new Uint8Array(buf), (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** 'yes', 'address' (this address isn't secure, so the browser refuses) or 'device' (no fingerprint reader, face or PIN set up). */
export async function fingerprintSupport() {
  if (!window.isSecureContext || /^[\d.]+$|^\[/.test(window.location.hostname)) return 'address'
  try { return await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable() ? 'yes' : 'device' } catch { return 'device' }
}

const plain = (e, cancelled) => {
  if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return new Error(cancelled)
  if (e?.name === 'InvalidStateError') return new Error('This device is already added.')
  return new Error('Your device could not check your fingerprint. Please try again.')
}

/** Asks for the finger to sign in; o: { challenge, rpId }. No name needed: the device knows whose it is. */
export async function askFingerprint(o) {
  let c
  try {
    c = await navigator.credentials.get({ publicKey: { challenge: toBytes(o.challenge), rpId: o.rpId, userVerification: 'required', hints: ['client-device'], timeout: 60000 } })
  } catch (e) { throw plain(e, 'Fingerprint sign-in was cancelled, or it isn\'t set up on this device yet. Sign in with your password, then add it in My profile.') }
  const r = c.response
  return { id: c.id, clientData: toText(r.clientDataJSON), authenticatorData: toText(r.authenticatorData), signature: toText(r.signature) }
}

/** Makes this device's key after checking the finger; o: the server's options. */
export async function addFingerprint(o) {
  let c
  try {
    c = await navigator.credentials.create({ publicKey: {
      challenge: toBytes(o.challenge), rp: { id: o.rpId, name: o.site || o.rpId },
      user: { id: toBytes(o.userHandle), name: o.userName, displayName: o.displayName },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      excludeCredentials: o.existing.map((id) => ({ type: 'public-key', id: toBytes(id) })),
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      hints: ['client-device'], attestation: 'none', timeout: 60000,
    } })
  } catch (e) { throw plain(e, 'Cancelled: nothing was added.') }
  const r = c.response
  return { clientData: toText(r.clientDataJSON), authenticatorData: toText(r.getAuthenticatorData()), publicKey: toText(r.getPublicKey()), algorithm: r.getPublicKeyAlgorithm(), label: deviceName() }
}

/** e.g. "Chrome on Windows". */
function deviceName() {
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'this device'
  return `${browser} on ${os}`
}
