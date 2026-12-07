import json,sys,tempfile,os
from pathlib import Path
from semantic import MODEL_ID,split
if __name__=="__main__":
    action=sys.argv[1]
    if action=="download":
        from transformers import AutoImageProcessor,Mask2FormerForUniversalSegmentation
        source=os.environ.get("STRATA_SEG_MODEL",MODEL_ID)
        AutoImageProcessor.from_pretrained(source)
        Mask2FormerForUniversalSegmentation.from_pretrained(source)
    elif action=="probe":
        from PIL import Image
        from semantic import model
        import torch
        processor,network,device=model()
        inputs=processor(images=Image.new("RGB",(128,96),(110,140,100)),return_tensors="pt").to(device)
        with torch.inference_mode():raw=network(**inputs)
        result=processor.post_process_panoptic_segmentation(raw,target_sizes=[(96,128)])[0]
        assert tuple(result["segmentation"].shape)==(96,128)
    elif action=="predict":print(json.dumps(split(Path(sys.argv[2]),json.loads(sys.argv[3]))))
