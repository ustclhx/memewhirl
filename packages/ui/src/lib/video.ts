/**
 * 没有封面图的视频在点播放前显示首帧：地址加上极短的起始时间片段。
 * Safari（含 iOS）在 preload="metadata" 时只读元数据、不解码画面，暂停的视频是一块底色；
 * 带起始时间时会定位并画出该帧。片段只由浏览器处理，不会发给服务器，不影响跳转后的签名地址。
 */
export function firstFrameSrc(url: string): string {
  return `${url}#t=0.001`
}
