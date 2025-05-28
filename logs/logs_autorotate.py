import os
from file_handling import autorotate

def log_autorotation_for_file(filename, folder="invoices/tmp"):
    pdf_path = os.path.join(folder, filename)
    
    print(f"\n🔍 Checking file: {pdf_path}")
    
    # Check initial page rotations
    rotations_before = autorotate.check_page_rotations(pdf_path)
    print(f"Page Rotations Before: {rotations_before}")
    
    # Check if PDF needs rotation
    needs_rotation = autorotate.pdf_needs_rotation(filename, folder)
    print(f"PDF Needs Rotation: {needs_rotation}")
    
    # Perform auto-rotation
    was_rotated = autorotate.auto_rotate(filename, folder)
    print(f"Was Rotated: {was_rotated}")
    
    # Check page rotations after running auto_rotate
    rotations_after = autorotate.check_page_rotations(pdf_path)
    print(f"Page Rotations After: {rotations_after}")

if __name__ == "__main__":
    # Replace this with your actual test file name
    test_filename = "Invoice_1668699_File_95433-1.pdf"
    test_folder = "invoices/tmp"
    
    log_autorotation_for_file(test_filename, test_folder)
