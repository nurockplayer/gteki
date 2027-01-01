COLORS={'lacquer':(.32,.72,.04,1),'ribbon':(.03,.04,.05,1)}

def apply(b):
    for name,color in COLORS.items():
        m=b.data.materials.get(name)
        if m is None:
            raise KeyError(f'material {name!r} not found')
        m.use_nodes=True
        p=m.node_tree.nodes.get('Principled BSDF')
        if p is None:
            raise KeyError(f'material {name!r} has no Principled BSDF')
        p.inputs['Base Color'].default_value=color
