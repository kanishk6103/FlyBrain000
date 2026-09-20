#!/usr/bin/env python3
"""Compact FlyWire v783 (Codex export) data for the browser brain panel.

Writes to public/data/:
  circuit_pos.f32   N*3 float32 positions (um, centered on the whole-brain centroid)
  circuit_type.u8   N   index into circuit.json "types"
  circuit_side.u8   N   0 = left, 1 = right, 2 = unknown
  circuit_col.u16   N   nearest column (0..720) of that side's eye (15-ring hex lattice), from a
                        per-(type, side) retinotopic projection of the neuron positions; 65535 = none
  bg_pos.f32        M*3 float32 positions of every other neuron in the brain
  circuit.json      types, counts, neurotransmitters, synapse table between types, bounds
"""
import json, os, re
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.normpath(os.path.join(HERE, '..', '..', 'data', 'raw'))
OUT = os.path.normpath(os.path.join(HERE, '..', 'public', 'data'))
os.makedirs(OUT, exist_ok=True)

# The looming-escape pathway, retina to descending neuron. DNp01 is the Giant Fiber.
TYPES = ['R1-6', 'L1', 'L2', 'Mi1', 'Tm3', 'Mi9', 'Tm1', 'Tm2',
         'T4a', 'T4b', 'T4c', 'T4d', 'T5a', 'T5b', 'T5c', 'T5d', 'LPLC2', 'LC4', 'DNp01']
RING = 15  # 1 + 3*15*16 = 721 columns, same lattice as flyvis / flygym


def hex_lattice(n=RING):
    """Axial (q, r) cells in a canonical order shared with src/core/hex.ts, plus 2D layout."""
    cells = []
    for r in range(-n, n + 1):
        for q in range(max(-n, -r - n), min(n, -r + n) + 1):
            cells.append((q, r))
    xy = np.array([[np.sqrt(3) * (q + r / 2), 1.5 * r] for q, r in cells])
    return cells, xy


cells, HEX_XY = hex_lattice()
assert len(cells) == 721

print('loading tables...', flush=True)
cl = pd.read_csv(f'{RAW}/classification.csv.gz', dtype=str)
ct = pd.read_csv(f'{RAW}/consolidated_cell_types.csv.gz', dtype=str)
nt = pd.read_csv(f'{RAW}/neurons.csv.gz', dtype=str, usecols=['root_id', 'nt_type'])
co = pd.read_csv(f'{RAW}/coordinates.csv.gz', dtype=str, usecols=['root_id', 'position']).drop_duplicates('root_id')
pos = np.array([[float(v) for v in re.findall(r'-?\d+', s)] for s in co['position']]) / 1000.0  # nm -> um
co = co.assign(x=pos[:, 0], y=pos[:, 1], z=pos[:, 2]).drop(columns='position')

df = (cl.merge(ct[['root_id', 'primary_type']], on='root_id', how='left')
        .merge(nt, on='root_id', how='left')
        .merge(co, on='root_id', how='inner'))
center = df[['x', 'y', 'z']].to_numpy().mean(axis=0)
df[['x', 'y', 'z']] -= center

circ = df[df['primary_type'].isin(TYPES)].copy()
circ['tidx'] = circ['primary_type'].map({t: i for i, t in enumerate(TYPES)}).astype(np.uint8)
circ['sidx'] = circ['side'].map({'left': 0, 'right': 1}).fillna(2).astype(np.uint8)
circ['col'] = np.full(len(circ), 65535, dtype=np.uint16)

# Retinotopic column assignment. Each retinotopic cell type forms a sheet in its optic lobe, so
# its principal plane is (approximately) that eye's visual space. Every neuron of a (type, side)
# is fitted to the full 721-column lattice of its own eye (left neurons → left eye, right → right).
for t in TYPES:
    if t == 'DNp01':
        continue
    for s in (0, 1):
        sel = (circ['tidx'] == TYPES.index(t)) & (circ['sidx'] == s)
        P = circ.loc[sel, ['x', 'y', 'z']].to_numpy()
        if len(P) < 3:
            continue
        Pc = P - P.mean(axis=0)
        _, _, Vt = np.linalg.svd(Pc, full_matrices=False)
        uv = Pc @ Vt[:2].T
        lo, hi = np.percentile(uv, 2, axis=0), np.percentile(uv, 98, axis=0)
        tlo, thi = HEX_XY.min(axis=0), HEX_XY.max(axis=0)
        uvn = (uv - lo) / np.maximum(hi - lo, 1e-9) * (thi - tlo) + tlo
        d = ((uvn[:, None, :] - HEX_XY[None, :, :]) ** 2).sum(-1)
        circ.loc[sel, 'col'] = d.argmin(axis=1).astype(np.uint16)

circ = circ.sort_values(['tidx', 'sidx']).reset_index(drop=True)
circ[['x', 'y', 'z']].to_numpy(dtype=np.float32).tofile(f'{OUT}/circuit_pos.f32')
circ['tidx'].to_numpy(dtype=np.uint8).tofile(f'{OUT}/circuit_type.u8')
circ['sidx'].to_numpy(dtype=np.uint8).tofile(f'{OUT}/circuit_side.u8')
circ['col'].to_numpy(dtype=np.uint16).tofile(f'{OUT}/circuit_col.u16')

bg = df[~df['root_id'].isin(circ['root_id'])]
bg[['x', 'y', 'z']].to_numpy(dtype=np.float32).tofile(f'{OUT}/bg_pos.f32')

print('synapse table...', flush=True)
ids = set(circ['root_id'])
tmap = dict(zip(circ['root_id'], circ['primary_type']))
syn: dict[str, int] = {}
for chunk in pd.read_csv(f'{RAW}/connections.csv.gz', usecols=['pre_root_id', 'post_root_id', 'syn_count'],
                         dtype={'pre_root_id': str, 'post_root_id': str, 'syn_count': np.int32}, chunksize=1_000_000):
    c = chunk[chunk['pre_root_id'].isin(ids) & chunk['post_root_id'].isin(ids)]
    if len(c) == 0:
        continue
    g = c.assign(a=c['pre_root_id'].map(tmap), b=c['post_root_id'].map(tmap)).groupby(['a', 'b'])['syn_count'].sum()
    for (a, b), v in g.items():
        syn[f'{a}>{b}'] = syn.get(f'{a}>{b}', 0) + int(v)

is_t = {t: circ['primary_type'] == t for t in TYPES}
meta = {
    'source': 'FlyWire FAFB v783 (Codex export), CC-BY 4.0',
    'units': 'um, centered on whole-brain centroid',
    'types': TYPES,
    'counts': {t: int(is_t[t].sum()) for t in TYPES},
    'by_side': {t: {'left': int((is_t[t] & (circ['sidx'] == 0)).sum()), 'right': int((is_t[t] & (circ['sidx'] == 1)).sum())} for t in TYPES},
    'nt': {t: (lambda m: m.iat[0] if len(m) else None)(circ.loc[is_t[t], 'nt_type'].dropna().mode()) for t in TYPES},
    'n_circuit': int(len(circ)), 'n_bg': int(len(bg)),
    'bounds': {'min': df[['x', 'y', 'z']].min().tolist(), 'max': df[['x', 'y', 'z']].max().tolist()},
    'hex_ring': RING,
    'synapses': dict(sorted(syn.items(), key=lambda kv: -kv[1])),
}
json.dump(meta, open(f'{OUT}/circuit.json', 'w'), indent=1)
print('done:', len(circ), 'circuit neurons,', len(bg), 'background,', len(syn), 'type pairs')
for k in ['LPLC2>DNp01', 'LC4>DNp01', 'T4a>LPLC2', 'T5a>LPLC2', 'T4a>LC4', 'Mi1>T4a', 'Tm3>T4a', 'Mi9>T4a',
          'Tm1>T5a', 'Tm2>T5a', 'L1>Mi1', 'L1>Tm3', 'L2>Tm1', 'L2>Tm2', 'R1-6>L1', 'R1-6>L2']:
    print(f'  {k}: {syn.get(k, 0)}')
