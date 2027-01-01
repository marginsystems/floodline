import acts
import acts_carry
import acts_free
import stalker

USES = {**acts.USES, **acts_carry.USES, **acts_free.USES}


def entry(cid, avatar, tex, sex, act, seed, **kw):
    return dict(avatar=avatar, tex=tex, sex=sex, act=act, seed=seed, uses=USES[cid], **kw)


CAST = {
    'nurse': entry('nurse', 'Professions/Medical_Female_01', 'f152', 'f', acts_carry.nurse, 21, hair=True, prop='clipboard'),
    'clerk': entry('clerk', 'Professions/Business_Male_02', 'm008', 'm', acts.clerk, 11, hair=True, prop='briefcase'),
    'elder': entry('elder', 'Adults/Male_Adult_03', 'm004', 'm', acts_carry.elder, 31, hair=True, hair_sat=0.2, prop='cane'),
    'guard': entry('guard', 'Professions/Security_Male_01', 'm171', 'm', acts.guard, 41, extra=['equipment']),
    'hoodie': entry('hoodie', 'Adults/Male_Adult_18', 'm023', 'm', acts_free.hoodie, 51),
    'courier': entry('courier', 'Professions/Delivery_Male_01', 'm112', 'm', acts_carry.courier, 61, sat=0.6, prop='parcel'),
    'lady': entry('lady', 'Adults/Female_Adult_14', 'f017', 'f', acts.lady, 71, hair=True, prop='handbag'),
    'worker': entry('worker', 'Professions/Construction_Male_02', 'm101', 'm', acts_free.worker, 81, extra=['helmet'], sat=0.65),
    'stalker': dict(avatar='Adults/Male_Adult_14', tex='m012', sex='m', seed=91, make=stalker.make, uses=stalker.USES),
}
