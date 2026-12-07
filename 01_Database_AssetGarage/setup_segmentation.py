"""Optional one-time setup in the same Python environment as the website."""
import subprocess,sys
subprocess.run([sys.executable,'-m','pip','install','torch>=2.6','torchvision','transformers>=4.46,<5','timm','pillow','scipy'],check=True)
from transformers import AutoImageProcessor,Mask2FormerForUniversalSegmentation
from semantic import MODEL_ID
AutoImageProcessor.from_pretrained(MODEL_ID)
Mask2FormerForUniversalSegmentation.from_pretrained(MODEL_ID)
print("Model ready. Restart the garage and select AI object masks.")
