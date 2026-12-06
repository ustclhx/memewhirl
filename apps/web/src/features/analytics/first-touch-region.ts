export const FIRST_TOUCH_DISABLED_ATTRIBUTE = 'data-no-first-touch'

// EU 国家、EEA 的 IS/LI/NO，以及英国；另含由 Cloudflare 单独标识的欧盟地区。
const countries = new Set(
  'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB AX GF GP MF MQ RE YT'.split(
    ' ',
  ),
)

export function disableFirstTouch(headers: Headers): boolean {
  return countries.has(headers.get('cf-ipcountry')?.toUpperCase() ?? '')
}

/** 浏览器可能带着另一地区的旧文档验证缓存；按当前请求重新取得 HTML。 */
export function documentRequestHeaders(request: Request): Headers {
  const headers = new Headers(request.headers)
  if (
    disableFirstTouch(headers) &&
    (headers.get('accept')?.includes('text/html') || headers.get('sec-fetch-dest') === 'document')
  ) {
    headers.delete('if-modified-since')
    headers.delete('if-none-match')
    headers.delete('if-range')
    headers.delete('range')
  }
  return headers
}
