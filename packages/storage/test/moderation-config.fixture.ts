// 仅供本地测试：按字母排序，数值由序号生成，与实际配置无关。
export const fixtureOrder = [
  'intimate_imagery',
  'minor_present',
  'public_figure',
  'sexual_or_nudity',
] as const
export const fixtureMinimums = Object.fromEntries(
  fixtureOrder.map((field, index) => [field, (index + 1) / 8]),
)
export const fixtureConfig = JSON.stringify({ order: fixtureOrder, minConfidence: fixtureMinimums })
