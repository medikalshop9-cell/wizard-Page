"""Read GGUF identity without loading tensor data or model weights into RAM."""
import hashlib
from pathlib import Path
import struct

FORMATS = {0:'B',1:'b',2:'H',3:'h',4:'I',5:'i',6:'f',7:'?',10:'Q',11:'q',12:'d'}


def metadata(path):
    size = Path(path).stat().st_size
    with Path(path).open('rb') as source:
        def read(count):
            value = source.read(count)
            if len(value) != count:
                raise ValueError('Truncated GGUF metadata')
            return value

        def number(fmt):
            return struct.unpack('<'+fmt,read(struct.calcsize('<'+fmt)))[0]

        def string(keep=True):
            count = number('Q')
            if count > size-source.tell():
                raise ValueError('Invalid GGUF string length')
            if keep:
                if count > 1024**2:
                    raise ValueError('Oversized identity field')
                return read(count).decode('utf-8')
            source.seek(count,1)

        def value(kind,keep):
            if kind in FORMATS:
                result = number(FORMATS[kind])
                return result if keep else None
            if kind == 8:
                return string(keep)
            if kind == 9:
                subtype,count = number('I'),number('Q')
                if count > size:
                    raise ValueError('Invalid GGUF array length')
                if subtype in FORMATS:
                    length = struct.calcsize('<'+FORMATS[subtype])*count
                    if length > size-source.tell():
                        raise ValueError('Truncated GGUF array')
                    source.seek(length,1)
                else:
                    for _ in range(count):
                        value(subtype,False)
                return None
            raise ValueError('Unknown GGUF metadata type')

        if read(4) != b'GGUF':
            raise ValueError('Not a GGUF model')
        version = number('I')
        if version != 3:
            raise ValueError('Expected GGUF version 3')
        tensors,entries = number('Q'),number('Q')
        if entries > 10000 or tensors > 100000:
            raise ValueError('Invalid GGUF header')
        fields = {}
        wanted = {'general.name','general.architecture','general.file_type','tokenizer.chat_template','qwen2.block_count','qwen2.embedding_length'}
        for _ in range(entries):
            key = string()
            parsed = value(number('I'),key in wanted)
            if key in wanted:
                fields[key] = parsed
        template = fields.pop('tokenizer.chat_template',None)
        if not isinstance(template,str) or not template:
            raise ValueError('GGUF has no chat template')
        return {'gguf_version':version,'tensor_count':tensors,'fields':fields,
                'chat_template_sha256':hashlib.sha256(template.encode()).hexdigest()}
