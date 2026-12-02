"""Verify that removing unused UI libraries reduced the shipping app, preserving VPN cores."""
import json
import os
import sys
import zipfile

new_path, old_path = sys.argv[1:]
with zipfile.ZipFile(new_path) as new, zipfile.ZipFile(old_path) as old:
    def dex_size(z):
        return sum(e.file_size for e in z.infolist() if e.filename.startswith('classes') and e.filename.endswith('.dex'))
    before, after = dex_size(old), dex_size(new)
    assert after < before * 0.8, 'Shipping bytecode did not shrink sufficiently'
    assert os.path.getsize(new_path) < 128 * 1024 * 1024, 'APK remains above the size target'
    for abi in ('armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'):
        names = ['libbox.so', 'libhev-socks5-tunnel.so']
        if abi in ('arm64-v8a', 'x86_64'):
            names.append('libvihtxray.so')
        for name in names:
            path = f'lib/{abi}/{name}'
            assert new.read(path) == old.read(path), 'VPN core changed: ' + path
    assert new.testzip() is None
    print(json.dumps({'previous_dex_bytes': before, 'dex_bytes': after,
                      'dex_reduction_percent': round((before-after)*100/before, 1),
                      'unchanged_vpn_cores': True, 'all_four_abis_preserved': True}))
