// 品牌词守卫的查词方法，只给测试用（features/obsession/guard.test.ts、features/memes/fashion-show.guard.test.tsx）。

/** 归一化：全角等兼容字符折成基本字符、去掉附加符号、小写 */
function normalize(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFKC').toLowerCase()
}

/** 各字段里出现的品牌词，返回「字段: 词」；词里的空格也匹配连字符与下划线（地址、文件名的写法） */
export function findBrands(
  fields: Readonly<Record<string, string>>,
  brands: readonly string[],
): string[] {
  return Object.entries(fields).flatMap(([field, value]) => {
    const text = normalize(value)
    return brands
      .filter((word) =>
        new RegExp(`(^|[^a-z0-9])${word.replaceAll(' ', '[\\s_-]+')}($|[^a-z0-9])`).test(text),
      )
      .map((word) => `${field}: ${word}`)
  })
}
