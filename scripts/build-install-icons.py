"""Build deterministic PNG app icons matching the existing diamond logo."""
import struct, zlib, pathlib, math
def chunk(tag, data):
    return struct.pack(">I",len(data))+tag+data+struct.pack(">I",zlib.crc32(tag+data)&0xffffffff)
def pixel(x,y):
    d=abs(x-96)+abs(y-96)
    r=(x-96)**2+(y-96)**2
    return (230,245,220) if (r<=25**2 and r>=12**2) or abs(d-73)<=7.78 else (23,62,54)
def build(n):
    rows=[]
    for j in range(n):
        row=bytearray([0])
        for i in range(n):
            samples=[pixel((i+x)*192/n,(j+y)*192/n) for x in (.25,.75) for y in (.25,.75)]
            row.extend(round(sum(s[k] for s in samples)/4) for k in range(3))
        rows.append(row)
    data=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',n,n,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows),9))+chunk(b'IEND',b'')
    pathlib.Path(f'icon-{n}.png').write_bytes(data)
for n in (192,512): build(n)
