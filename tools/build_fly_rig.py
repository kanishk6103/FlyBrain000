#!/usr/bin/env python3
"""Build public/assets/fly/rig.json from the NeuroMechFly (flygym) MJCF body tree.

flygym 2.x ships the body meshes (Apache-2.0) as left + center STL parts; right-side parts are
the left meshes mirrored across the sagittal plane. The legacy MJCF carries the full body tree
with positions/quaternions, which we map onto the current mesh filenames.
Frame: MuJoCo (x forward, y left, z up), quaternions [w, x, y, z], units mm.
"""
import json, os, struct
import numpy as np
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.normpath(os.path.join(HERE, '..', '..', '.cache', 'assets_fly'))
MESHES = os.path.normpath(os.path.join(HERE, '..', 'public', 'assets', 'fly', 'meshes'))
OUT = os.path.normpath(os.path.join(HERE, '..', 'public', 'assets', 'fly', 'rig.json'))

CENTER = {'Thorax': 'c_thorax', 'A1A2': 'c_abdomen12', 'A3': 'c_abdomen3', 'A4': 'c_abdomen4', 'A5': 'c_abdomen5',
          'A6': 'c_abdomen6', 'Head': 'c_head', 'Rostrum': 'c_rostrum', 'Haustellum': 'c_haustellum'}
SIDED = {'Wing': 'l_wing', 'Haltere': 'l_haltere', 'Eye': 'l_eye', 'Pedicel': 'l_pedicel',
         'Funiculus': 'l_funiculus', 'Arista': 'l_arista'}
LEG = {'F': 'lf', 'M': 'lm', 'H': 'lh'}
SEG = {'Coxa': 'coxa', 'Femur': 'trochanterfemur', 'Tibia': 'tibia'}


def mesh_for(name):
    if name in CENTER:
        return CENTER[name], False
    if name and name[0] in 'LR':
        mirror, rest = name[0] == 'R', name[1:]
        if rest in SIDED:
            return SIDED[rest], mirror
        if rest[0] in LEG:
            return f"{LEG[rest[0]]}_{SEG.get(rest[1:], rest[1:].lower())}", mirror
    return None, False


def stl_bounds(path):
    with open(path, 'rb') as fh:
        fh.seek(80)
        n = struct.unpack('<I', fh.read(4))[0]
        data = np.frombuffer(fh.read(n * 50), dtype=np.dtype([('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')]))
    v = data['v'].reshape(-1, 3)
    return {'min': v.min(0).round(4).tolist(), 'max': v.max(0).round(4).tolist(), 'tris': int(n)}


root = ET.parse(f'{CACHE}/flygym1_seqikpy_yawpitchroll.xml').getroot()
nodes, missing = [], []


def walk(b, parent):
    name = b.get('name')
    mesh, mirror = mesh_for(name)
    if mesh and not os.path.exists(f'{MESHES}/{mesh}.stl'):
        missing.append((name, mesh)); mesh = None
    nodes.append({'name': name, 'parent': parent,
                  'pos': [float(v) for v in b.get('pos', '0 0 0').split()],
                  'quat': [float(v) for v in b.get('quat', '1 0 0 0').split()],
                  'mesh': f'{mesh}.stl' if mesh else None, 'mirror': mirror})
    for c in b.findall('body'):
        walk(c, name)


for b in root.find('worldbody').findall('body'):
    walk(b, None)

bounds = {f: stl_bounds(f'{MESHES}/{f}') for f in sorted(os.listdir(MESHES)) if f.endswith('.stl')}
rig = {'source': 'NeuroMechFly v2 body (flygym, Apache-2.0); tree from legacy MJCF',
       'frame': 'mujoco: x forward, y left, z up; quat [w,x,y,z]; mm', 'mesh_scale': 1000,
       'nodes': nodes, 'mesh_bounds': bounds}
json.dump(rig, open(OUT, 'w'), indent=1)
print(f'{len(nodes)} bodies, {sum(1 for n in nodes if n["mesh"])} with meshes, missing: {missing}')
for k in ['c_thorax.stl', 'c_head.stl', 'l_eye.stl', 'l_wing.stl', 'lf_coxa.stl', 'lf_tibia.stl', 'c_abdomen12.stl']:
    print(f'  {k:18s} {bounds[k]}')
