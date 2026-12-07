{% set r = states.sensor.kitchen_recipe %}
{% if r and r.state not in ['unavailable', 'unknown', ''] %}
{% set a = r.attributes %}
# {{ r.state }}
{% if a.get('description') %}*{{ a.get('description') }}*{% endif %}

{% set meta = [] %}{% if a.get('servings') %}{% set meta = meta + ['🍽 ' ~ a.get('servings')] %}{% endif %}{% if a.get('prepMinutes') %}{% set meta = meta + ['🔪 ' ~ a.get('prepMinutes') ~ ' min prep'] %}{% endif %}{% if a.get('cookMinutes') %}{% set meta = meta + ['🔥 ' ~ a.get('cookMinutes') ~ ' min cook'] %}{% endif %}
{{ meta | join(' · ') }}

## Ingredients
{% set ns = namespace(g='') %}{% for i in a.get('ingredients') or [] %}{% if i.get('groupName') and i.get('groupName') != ns.g %}{% set ns.g = i.get('groupName') %}
**{{ ns.g }}**
{% endif %}- {% if i.get('quantity') %}**{{ i.get('quantity') }}{% if i.get('unit') %} {{ i.get('unit') }}{% endif %}** {% endif %}{{ i.text }}{% if i.get('note') %} — *{{ i.get('note') }}*{% endif %}
{% endfor %}

## Method
{% set ns = namespace(g='', n=0) %}{% for s in a.get('steps') or [] %}{% if s.get('groupName') and s.get('groupName') != ns.g %}{% set ns.g = s.get('groupName') %}
**{{ ns.g }}**
{% endif %}{% set ns.n = ns.n + 1 %}{{ ns.n }}. {{ s.text }}
{% endfor %}
{% if a.get('notesMd') %}
## Notes
{{ a.get('notesMd') }}
{% endif %}
{% else %}
# 🍲 No recipe on the panel
Pick one with **Recipe** above, or tap **Open resepti** and choose there.
{% endif %}
