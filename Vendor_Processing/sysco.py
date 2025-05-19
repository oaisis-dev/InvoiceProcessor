import re

def validate_quantity(qty):
    match = re.match(r"(\d+)", qty.strip())
    if match:
        return int(match.group(1))
    else:
        print(f"Invalid quantity format: '{qty}'")
        return 'N/A'

def validate_pack_size(value: str) -> tuple:
    """
    Parses a wide range of pack-size formats into (pack, size).

    Supported formats:
    - Numeric: '65' → '6','5'
    - Decimal: '619.6' → '6','19.6'
    - Dash: '1012-14' → '10','12-14'
    - AlphaNumeric: 'ONLY18' → 'ONLY','18'

    Returns:
        tuple: (pack: str, size: str)
    """
    value = value.strip()

    try:
        # Case: Alpha + numeric (e.g., ONLY18)
        match = re.match(r"^([A-Za-z\-]+)(\d+)$", value)
        if match:
            return match.group(1), match.group(2)

        # Case: Dash like 1012-14
        match = re.match(r"^(\d{2})(\d+-\d+)$", value)
        if match:
            return match.group(1), match.group(2)

        # Case: Standard numeric or decimal (e.g., 619.6, 65)
        if re.match(r"^\d+(\.\d+)?$", value):
            return value[0], value[1:]

    except Exception as e:
        print("exception occured - "+str(e))

    return "N/A", "N/A"

def vertical_data_preprocess(data):
    if data['pack'] =="" or data['size'] == "":
        pack,size = validate_pack_size(data['pack'] if data['pack']!="" else data['size'])
    if data['unit']=="":
        if data['size'].lower() == 'lb' or data['size'].lower() == 'oz' or data['size'].lower() == '#' or 'avg' in data['size'].lower():
            data['unit']=data['size']
        else:
            data['unit']='N/A'
    data['pack'] = pack
    data['size'] = size

def preprocess(text):
    items = []
    lines = text.splitlines()
    pattern = re.compile(
        r"^\s*(\w)\s+(\d+)\s*([a-zA-Z]*?)\s*([a-zA-Z]*)\s+([\d\.-]*)\s*([Ll][Bb]|[Gg][Aa][lL]|[oO][zZ]|[cC][tT]|#[Aa][vV][gG]|#|[oO][nN][lL][yY]|[fF][tT])(.*)[ ]+(\d+)\s+([\d\.]+)\s+([\d\.]+)")

    for line in lines:
        match = pattern.search(line)
        if match:
            loc = match.group(1).strip()
            quantity = match.group(2)
            ext = match.group(3).strip()
            cont = match.group(4).strip()
            pack_size = match.group(5).strip()
            unit = match.group(6).strip()
            description = match.group(7).strip()
            item_code = match.group(8).strip()
            unit_price = match.group(9).strip()
            extended_price = match.group(10).strip()

            quantity = validate_quantity(quantity)
            pack,size = validate_pack_size(pack_size)
            
            item = {
                'loc':loc,
                'qty':quantity,
                'ext':ext,
                'cont':cont,
                'pack':pack,
                'size':size,
                'unit':unit,
                'description':description,
                'code':item_code,
                'unit_price':unit_price,
                'extended_price':extended_price
                }
            items.append(item)

        match = re.search(r"[tT]\/[wW][tT]=+\s*(\d+[\.\d]*)",line)
        if match:
            t_weight = match.group(1).strip()
            if len(items)>0:
                items[-1]['size']=t_weight

    return items