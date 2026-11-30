#!/usr/bin/env python3
"""生成网页版 zip：从目录递归打包，保留相对路径，零压缩、FAT 风格。

用法: pack_zip.py 输出.zip 源目录 [排除的子目录名...]
"""
import sys, zipfile, os


def main():
    if len(sys.argv) < 3:
        sys.exit("用法: pack_zip.py 输出.zip 源目录 [排除项...]")
    out, root = sys.argv[1], sys.argv[2]
    exclude = set(sys.argv[3:])

    files = []
    for base, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in exclude and not d.startswith('.'))
        for n in sorted(names):
            if n.startswith('.'):
                continue
            files.append(os.path.join(base, n))

    with zipfile.ZipFile(out, 'w', zipfile.ZIP_STORED) as z:
        for path in files:
            rel = os.path.relpath(path, root).replace(os.sep, '/')
            info = zipfile.ZipInfo(rel, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_STORED
            info.create_system = 0
            info.create_version = 20
            info.extract_version = 10
            info.flag_bits = 0
            info.external_attr = 0o600 << 16
            with open(path, 'rb') as f:
                z.writestr(info, f.read())
    print(f'打包 {len(files)} 个文件')


if __name__ == '__main__':
    main()
