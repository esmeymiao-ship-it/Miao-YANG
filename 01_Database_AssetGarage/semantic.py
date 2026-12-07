"""Optional local panoptic inference. The basic web app does not import torch."""
from functools import lru_cache
from threading import Lock
import os,base64
from pathlib import Path
lock=Lock()
MODEL_ID="facebook/mask2former-swin-small-coco-panoptic"
@lru_cache(maxsize=1)
def model():
    import torch
    from transformers import AutoImageProcessor,Mask2FormerForUniversalSegmentation
    name=os.environ.get('STRATA_SEG_MODEL',MODEL_ID)
    processor=AutoImageProcessor.from_pretrained(name,local_files_only=True)
    network=Mask2FormerForUniversalSegmentation.from_pretrained(name,local_files_only=True).eval()
    device='cuda' if torch.cuda.is_available() else 'cpu'
    return processor,network.to(device),device
def split(path,box):
    with lock:
        from PIL import Image
        import torch
        processor,network,device=model()
        with Image.open(path) as im:
            x,y,w,h=box
            bounds=(round(im.width*x),round(im.height*y),round(im.width*(x+w)),round(im.height*(y+h)))
            crop=im.crop(bounds).convert('RGB')
        crop.thumbnail((512,512))
        with torch.inference_mode():
            out=network(**processor(images=crop,return_tensors='pt').to(device))
            result=processor.post_process_panoptic_segmentation(out,target_sizes=[(crop.height,crop.width)])[0]
        seg=result['segmentation'].cpu().numpy()
        import numpy as np
        mask=np.zeros(seg.shape,dtype=np.uint8);names={}
        for i,info in enumerate(result['segments_info'][:254],1):
            mask[seg==info['id']]=i
            names[i]=network.config.id2label[info['label_id']]
        if not names:raise ValueError("Empty segmentation")
        return dict(w=crop.width,h=crop.height,mask=base64.b64encode(mask.tobytes()).decode(),names=names)
