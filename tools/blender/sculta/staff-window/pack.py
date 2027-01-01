from pathlib import Path
import json,struct
from PIL import Image,ImageChops
root=Path(__file__).resolve().parent
for skin in ['assistance']:
    for tier,n in [('full',1536),('mobile',768)]:
        src=root.parents[3]/'assets/library/staff-window'/tier
        png=root/skin/(tier+'.png')
        img=Image.open(png).convert('RGB')
        assert img.size==(n,n)
        if tier=='full':
            old=Image.open(root/'full.png').convert('RGB')
            diff=ImageChops.difference(old,img)
            assert diff.getbbox() and not diff.crop((0,305,1536,1536)).getbbox()
        b=(src/'staff-window.glb').read_bytes()
        size=struct.unpack_from('<I',b,12)[0]
        j=json.loads(b[20:20+size])
        data=b[28+size:]
        assert len(j['images'])==1 and j['images'][0]['mimeType']=='image/png'
        views=j['bufferViews']
        i=j['images'][0]['bufferView']
        def nonimage(data):
            return [data[v.get('byteOffset',0):v.get('byteOffset',0)+v['byteLength']] for k,v in enumerate(views) if k!=i]
        before=nonimage(data)
        start=views[i]['byteOffset']
        end=start+((views[i]['byteLength']+3)//4)*4
        raw=png.read_bytes()
        updated=data[:start]+raw+b'\0'*(-len(raw)%4)+data[end:]
        for v in views:
            if v.get('byteOffset',0)>=end:v['byteOffset']+=len(updated)-len(data)
        views[i]['byteLength']=len(raw)
        assert before==nonimage(updated)
        j['buffers'][0]['byteLength']=len(updated)
        doc=json.dumps(j,separators=(',',':')).encode()
        doc+=b' '*(-len(doc)%4)
        glb=struct.pack('<4sIII4s',b'glTF',2,28+len(doc)+len(updated),len(doc),b'JSON')+doc+struct.pack('<I4s',len(updated),b'BIN\0')+updated
        out=src/skin
        out.mkdir(parents=True,exist_ok=True)
        (out/'staff-window.glb').write_bytes(glb)
        meta=json.loads((src/'manifest.json').read_text())
        meta.update(file='staff-window.glb',bytes=len(glb),variant=skin)
        (out/'manifest.json').write_text(json.dumps(meta,indent=2)+'\n')
        print(tier,len(glb),len(before),'non-image buffers identical')
